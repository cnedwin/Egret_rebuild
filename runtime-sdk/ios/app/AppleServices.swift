// SPDX-License-Identifier: Apache-2.0
import Foundation
import CoreFoundation
#if os(iOS)
import UIKit
#endif

// Account material and signed transactions are transient return values. Never
// use an OS error description as a bridge result, log or diagnostic field.
enum AppleServiceError: String, Error {
    case invalid = "INVALID_REQUEST"
    case busy = "BUSY"
    case unavailable = "UNAVAILABLE"
    case canceled = "CANCELED"
    case suspended = "SUSPENDED"
    case unverified = "UNVERIFIED"
    case tooLarge = "TOO_LARGE"
    case notFound = "NOT_FOUND"
}

struct AppleProfile {
    let productIDs: Set<String>
    let signIn: Bool

    init?(_ data: Data) {
        guard data.count <= 65536, let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              Set(object.keys).isSubset(of: ["schemaVersion", "gameCenter", "storeKit", "signInWithApple"]),
              let version = object["schemaVersion"] as? NSNumber, CFGetTypeID(version) != CFBooleanGetTypeID(),
              version == 1 else { return nil }
        signIn = object["signInWithApple"] != nil
        if signIn && (object["signInWithApple"] as? [String: Any])?.isEmpty != true { return nil }
        if let value = object["storeKit"] {
            guard let store = value as? [String: Any], store.count == 1,
                  let ids = store["productIDs"] as? [String], (1...100).contains(ids.count),
                  ids.allSatisfy({ $0.utf8.count <= 100 && $0.range(of: #"^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\z"#, options:.regularExpression) != nil }),
                  Set(ids).count == ids.count else { return nil }
            productIDs = Set(ids)
        } else { productIDs = [] }
        if !signIn && productIDs.isEmpty { return nil }
    }
}

enum AppleCommand: Equatable {
    case signIn(state: String, nonce: String)
    case products
    case purchase(String, UUID)
    case updates
    case page(unfinished: Bool, after: UInt64?, account: UUID? = nil)
    case restore
    case finish(UInt64, account: UUID? = nil)

    static func identifier(_ text: String?) -> UInt64? {
        guard let text, let id = UInt64(text), id > 0, String(id) == text else { return nil }
        return id
    }

    static func account(_ token: String?) -> UUID? {
        guard let token, let account = UUID(uuidString: token),
              account.uuidString == token.uppercased(), account.uuidString != "00000000-0000-0000-0000-000000000000"
        else { return nil }
        return account
    }

    static func parse(_ action: String, _ json: String, _ profile: AppleProfile) -> Self? {
        guard json.utf8.count <= 2048,
              let args = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: String],
              let op = args["operation"] else { return nil }
        if action == "egret.signInWithApple" {
            guard profile.signIn, args.count == 3, op == "signIn",
                  let state = args["state"], let nonce = args["nonce"],
                  [state,nonce].allSatisfy({ $0.range(of: #"^[A-Za-z0-9_-]{16,256}\z"#, options:.regularExpression) != nil })
            else { return nil }
            return .signIn(state: state, nonce: nonce)
        }
        guard action == "egret.storeKit", !profile.productIDs.isEmpty else { return nil }
        switch op {
        case "products" where args.count == 1: return .products
        case "updates" where args.count == 1: return .updates
        case "restore" where args.count == 1: return .restore
        case "purchase" where args.count == 3:
            guard let id = args["productID"], profile.productIDs.contains(id),
                  let account = account(args["appAccountToken"])
            else { return nil }
            return .purchase(id,account)
        case "finish" where args.count == 2:
            guard let id = identifier(args["transactionID"]) else { return nil }
            return .finish(id)
        case "unfinished", "currentEntitlements":
            let token = account(args["appAccountToken"])
            let cursor = identifier(args["cursor"])
            guard Set(args.keys).isSubset(of:["operation","appAccountToken","cursor"]),
                  args["cursor"] == nil || cursor != nil, args["appAccountToken"] == nil || token != nil
            else { return nil }
            return .page(unfinished: op == "unfinished", after: cursor, account:token)
        default: return nil
        }
    }
}

struct AppleReply {
    let fields: [String: Any]
    var delivered: [UInt64] = []
    static let ok = AppleReply(fields: ["ok":true])

    static func login(challenge: String, state: String?, token: Data?, code: Data?) throws -> AppleReply {
        guard state == challenge,
              let token, (1...12288).contains(token.count), let identity = String(data:token,encoding:.utf8),
              let code, (1...2048).contains(code.count), let authorization = String(data:code,encoding:.utf8)
        else { throw AppleServiceError.unverified }
        return AppleReply(fields:["state":challenge,"identityToken":identity,"authorizationCode":authorization])
    }

    func json() throws -> String {
        let data = try JSONSerialization.data(withJSONObject: fields, options: .withoutEscapingSlashes)
        guard data.count <= 2 * 1024 * 1024 else { throw AppleServiceError.tooLarge }
        return String(decoding:data,as:UTF8.self)
    }
}

// Keep only the smallest IDs above the cursor, plus one lookahead. The store
// sequence need not arrive in order and consumables may span many pages.
struct AppleReceiptPage {
    private var entries: [(id: UInt64, fields: [String:String])] = []
    private let after: UInt64
    private let limit = 4
    private let account: UUID?
    init(after: UInt64?, account: UUID? = nil) {
        self.after = after ?? 0
        self.account = account
    }

    static func fields(_ id: UInt64, _ product: String, _ jws: String) throws -> [String:String] {
        guard id > 0, !jws.isEmpty else { throw AppleServiceError.unverified }
        guard jws.utf8.count <= 256 * 1024 else { throw AppleServiceError.tooLarge }
        return ["productID":product,"transactionID":String(id),"jws":jws]
    }
    mutating func include(_ id: UInt64, _ product: String, _ jws: @autoclosure () -> String, account owner: UUID? = nil) throws {
        guard account == nil || account == owner else { return }
        guard id > after, !entries.contains(where: { $0.id == id }) else { return }
        let index = entries.firstIndex(where: { $0.id > id }) ?? entries.count
        guard index <= limit else { return }
        entries.insert((id,try Self.fields(id,product,jws())),at:index)
        if entries.count > limit + 1 { entries.removeLast() }
    }
    func result(unfinished: Bool) -> AppleReply {
        let page = entries.prefix(limit)
        var fields: [String:Any] = ["transactions":page.map(\.fields)]
        if entries.count > limit, let last = page.last { fields["nextCursor"] = String(last.id) }
        return AppleReply(fields:fields,delivered:unfinished ? page.map(\.id) : [])
    }
}

@MainActor protocol AppleProvider: AnyObject {
    func run(_ command: AppleCommand) async throws -> AppleReply
    func close()
}

@MainActor
@objc(EgretAppleServices)
public final class EgretAppleServices: NSObject {
    public typealias Reply = (UInt32,Bool,String) -> Void
    private let profile: AppleProfile
    private let signIn: AppleProvider?
    private let store: AppleProvider?
    private var reply: Reply?
    private var active: UInt32?
    private var lastRequest: UInt32 = 0
    private var task: Task<Void,Never>?
    private var suspended = false
    private var deferred: (() -> Void)?
    private var delivered: [UInt64] = []
    private var deliveryAccount: UUID?

    init(profile: AppleProfile, signIn: AppleProvider?, store: AppleProvider?, reply: @escaping Reply) {
        self.profile = profile
        self.signIn = signIn
        self.store = store
        self.reply = reply
    }

    #if os(iOS)
    @objc(initWithProfile:presenter:reply:)
    public convenience init?(profile data: Data, presenter: UIViewController, reply: @escaping Reply) {
        guard let profile = AppleProfile(data) else { return nil }
        var identity: AppleProvider?
        var commerce: AppleProvider?
        #if EGRET_APPLE_SIGN_IN
        guard profile.signIn else { return nil }
        identity = EgretAppleSignIn(presenter:presenter)
        #else
        guard !profile.signIn else { return nil }
        #endif
        #if EGRET_STORE_KIT
        guard !profile.productIDs.isEmpty else { return nil }
        commerce = EgretAppleStoreKit(presenter:presenter,allowed:profile.productIDs)
        #else
        guard profile.productIDs.isEmpty else { return nil }
        #endif
        self.init(profile:profile,signIn:identity,store:commerce,reply:reply)
    }
    #endif

    @objc public func dispatchJobs(_ jobs: [Any]) {
        for value in jobs {
            guard reply != nil, let job = value as? NSDictionary, let number = job["id"] as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(),
                  let id = UInt32(exactly:number.doubleValue), id > 0, id <= Int32.max else { continue }
            if job["cancel"] as? Bool == true {
                if active == id { cancel() }
                continue
            }
            guard id > lastRequest else { continue }
            lastRequest = id
            let action = job["action"] as? String ?? ""
            let prefix = action == "egret.signInWithApple" ? "APPLE_SIGN_IN_" : "STORE_KIT_"
            guard let json = job["json"] as? String, let command = AppleCommand.parse(action,json,profile),
                  let provider = action == "egret.signInWithApple" ? signIn : store else {
                reply?(id,false,prefix + "INVALID_REQUEST")
                continue
            }
            if suspended { reply?(id,false,prefix + "SUSPENDED");continue }
            if active != nil { reply?(id,false,prefix + "BUSY");continue }
            let accepted: AppleCommand
            if case let .finish(transaction,_) = command {
                guard delivered.contains(transaction) else {
                    reply?(id,false,prefix + "NOT_FOUND")
                    continue
                }
                accepted = .finish(transaction,account:deliveryAccount)
            } else {
                accepted = command
                switch command {
                case let .purchase(_,account): selectAccount(account)
                case let .page(_,_,account): selectAccount(account)
                default: break
                }
            }
            active = id
            task = Task { [weak self] in
                do {
                    try Task.checkCancellation()
                    guard self?.suspended == false else { throw AppleServiceError.suspended }
                    let value = try await provider.run(accepted)
                    try Task.checkCancellation()
                    let text = try value.json()
                    self?.complete(id) { service in
                        // A finish is a separate game acknowledgement after its
                        // backend verifies and durably delivers the signed order.
                        if case let .finish(transaction,_) = command { service.delivered.removeAll { $0 == transaction } }
                        for transaction in value.delivered {
                            service.delivered.removeAll { $0 == transaction }
                            service.delivered.append(transaction)
                        }
                        service.delivered = Array(service.delivered.suffix(256))
                        service.reply?(id,true,text)
                    }
                } catch {
                    let code = (error as? AppleServiceError) ?? .unavailable
                    self?.complete(id) { $0.reply?(id,false,prefix + code.rawValue) }
                }
            }
        }
    }

    private func selectAccount(_ token: UUID?) {
        if deliveryAccount != token {
            delivered.removeAll()
            deliveryAccount = token
        }
    }

    private func complete(_ id: UInt32, _ deliver: @escaping (EgretAppleServices) -> Void) {
        guard active == id, reply != nil else { return }
        if suspended {
            deferred = { [weak self] in self?.complete(id,deliver) }
            return
        }
        active = nil
        task = nil
        deliver(self)
    }

    @objc public func setSuspended(_ value: Bool) {
        suspended = value
        if !value {
            let send = deferred
            deferred = nil
            send?()
        }
    }
    private func cancel() {
        active = nil
        deferred = nil
        task?.cancel()
        task = nil
    }
    @objc public func close() {
        guard reply != nil else { return }
        reply = nil
        cancel()
        delivered.removeAll()
        deliveryAccount = nil
        signIn?.close()
        store?.close()
    }
}
