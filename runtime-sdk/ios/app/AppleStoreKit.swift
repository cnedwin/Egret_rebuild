// SPDX-License-Identifier: Apache-2.0
import StoreKit
import UIKit

@MainActor
final class EgretAppleStoreKit: AppleProvider {
    private weak var presenter: UIViewController?
    private let allowed: Set<String>
    private var revision = UUID()
    private var listener: Task<Void,Never>?
    private var inFlight = false

    init(presenter: UIViewController, allowed: Set<String>) {
        self.presenter = presenter
        self.allowed = allowed
        // Start before the first game frame. An update is a rescan hint only.
        // StoreKit retains unfinished orders across process termination.
        listener = Task { [weak self] in
            for await result in Transaction.updates {
                guard !Task.isCancelled, let self else { return }
                if case let .verified(transaction) = result, self.allowed.contains(transaction.productID) {
                    self.revision = UUID()
                }
            }
        }
    }

    func close() {
        listener?.cancel()
        listener = nil
    }

    func run(_ command: AppleCommand) async throws -> AppleReply {
        // Canceling a host promise cannot undo an in-flight App Store sheet.
        guard !inFlight else { throw AppleServiceError.busy }
        inFlight = true
        defer { inFlight = false }
        switch command {
        case .products:
            let products = try await Product.products(for:allowed).filter { allowed.contains($0.id) }.sorted { $0.id < $1.id }
            return AppleReply(fields:["products":products.map {
                ["productID":$0.id,"displayName":$0.displayName,"displayPrice":$0.displayPrice,
                 "description":$0.description,"type":$0.type.rawValue]
            }])
        case let .purchase(id,token):
            guard allowed.contains(id),
                  let product = try await Product.products(for:[id]).first(where: { $0.id == id })
            else { throw AppleServiceError.notFound }
            try Task.checkCancellation()
            let scene = try foreground()
            let options: Set<Product.PurchaseOption> = [.appAccountToken(token)]
            let result: Product.PurchaseResult
            if #available(iOS 17, *) {
                result = try await product.purchase(confirmIn:scene,options:options)
            } else {
                result = try await product.purchase(options:options)
            }
            switch result {
            case let .success(verification):
                revision = UUID()
                guard case let .verified(order) = verification, order.productID == id,
                      order.appAccountToken == token, order.revocationDate == nil
                else { throw AppleServiceError.unverified }
                let value = try AppleReceiptPage.fields(order.id,id,verification.jwsRepresentation)
                return AppleReply(fields:["status":"purchased","transaction":value],delivered:[order.id])
            case .pending: return AppleReply(fields:["status":"pending"])
            case .userCancelled: return AppleReply(fields:["status":"canceled"])
            @unknown default: throw AppleServiceError.unavailable
            }
        case .updates:
            return AppleReply(fields:["revision":revision.uuidString])
        case let .page(unfinished,cursor,account):
            var page = AppleReceiptPage(after:cursor,account:account)
            for await result in unfinished ? Transaction.unfinished : Transaction.currentEntitlements {
                try Task.checkCancellation()
                guard case let .verified(order) = result, allowed.contains(order.productID) else { continue }
                try page.include(order.id,order.productID,result.jwsRepresentation,account:order.appAccountToken)
            }
            return page.result(unfinished:unfinished)
        case .restore:
            // Only the explicit Restore Purchases action may trigger the system prompt.
            _ = try foreground()
            try await AppStore.sync()
            revision = UUID()
            return .ok
        case let .finish(id,account):
            for await result in Transaction.unfinished {
                try Task.checkCancellation()
                guard case let .verified(order) = result, order.id == id, allowed.contains(order.productID) else { continue }
                guard account == nil || account == order.appAccountToken else { throw AppleServiceError.notFound }
                await order.finish()
                revision = UUID()
                return .ok
            }
            throw AppleServiceError.notFound
        case .signIn:
            throw AppleServiceError.invalid
        }
    }

    private func foreground() throws -> UIWindowScene {
        guard let host = presenter, let scene = host.viewIfLoaded?.window?.windowScene,
              scene.activationState == .foregroundActive, host.presentedViewController == nil
        else { throw AppleServiceError.busy }
        return scene
    }
}
