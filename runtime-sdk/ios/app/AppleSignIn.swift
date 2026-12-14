// SPDX-License-Identifier: Apache-2.0
import AuthenticationServices
import UIKit

@MainActor
final class EgretAppleSignIn: AppleProvider {
    private weak var presenter: UIViewController?
    private var login: AppleLogin?

    init(presenter: UIViewController) { self.presenter = presenter }

    func run(_ command: AppleCommand) async throws -> AppleReply {
        guard case let .signIn(state,nonce) = command else { throw AppleServiceError.invalid }
        guard login == nil, let host = presenter, let window = host.viewIfLoaded?.window,
              window.windowScene?.activationState == .foregroundActive,
              host.presentedViewController == nil else { throw AppleServiceError.busy }
        let flow = AppleLogin(window:window,state:state,nonce:nonce)
        login = flow
        defer { login = nil }
        return try await withTaskCancellationHandler {
            try Task.checkCancellation()
            return try await flow.perform()
        } onCancel: {
            Task { @MainActor in flow.cancel() }
        }
    }

    func close() { login?.cancel() }
}

// The server owns the challenge. Request no profile fields and never persist
// the identity token, code, or account identifier in the player.
@MainActor
private final class AppleLogin: NSObject, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    private let window: UIWindow
    private let state: String
    private let controller: ASAuthorizationController
    private var continuation: CheckedContinuation<AppleReply, Error>?

    init(window: UIWindow, state: String, nonce: String) {
        self.window = window
        self.state = state
        let request = ASAuthorizationAppleIDProvider().createRequest()
        request.state = state
        request.nonce = nonce
        controller = ASAuthorizationController(authorizationRequests: [request])
    }

    func perform() async throws -> AppleReply {
        try await withCheckedThrowingContinuation { continuation in
            self.continuation = continuation
            controller.delegate = self
            controller.presentationContextProvider = self
            controller.performRequests()
        }
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor { window }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard controller === self.controller else { return }
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential else {
            finish(.failure(AppleServiceError.unverified))
            return
        }
        finish(Result {
            try AppleReply.login(challenge:state,state:credential.state,
                                 token:credential.identityToken,code:credential.authorizationCode)
        })
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        guard controller === self.controller else { return }
        let canceled = (error as? ASAuthorizationError)?.code == .canceled
        finish(.failure(canceled ? AppleServiceError.canceled : AppleServiceError.unavailable))
    }

    private func finish(_ result: Result<AppleReply, Error>) {
        let pending = continuation
        continuation = nil
        controller.delegate = nil
        controller.presentationContextProvider = nil
        pending?.resume(with:result)
    }

    func cancel() {
        guard continuation != nil else { return }
        finish(.failure(AppleServiceError.canceled))
        controller.cancel()
    }
}
