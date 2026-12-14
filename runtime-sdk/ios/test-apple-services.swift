// SPDX-License-Identifier: Apache-2.0
// Exercise the production bridge and receipt pager without contacting Apple.
import Foundation

@MainActor
private final class ControlledApple: AppleProvider {
    var commands: [AppleCommand] = []
    var closed = false
    var hold = false

    func run(_ command: AppleCommand) async throws -> AppleReply {
        commands.append(command)
        while hold { try await Task.sleep(nanoseconds: 1_000_000) }
        switch command {
        case .purchase:
            return AppleReply(fields:["status":"purchased"],delivered:[93])
        case let .page(unfinished,cursor,account):
            var page = AppleReceiptPage(after:cursor,account:account)
            try page.include(94,"coins","receipt",account:UUID(uuidString:"43a90942-3450-4ed7-8bea-97740d500cf2"))
            return page.result(unfinished:unfinished)
        case .products:
            throw NSError(domain:"Private details",code:12,userInfo:[NSLocalizedDescriptionKey:"hidden"])
        default:
            return .ok
        }
    }
    func close() { closed = true }
}

@main
private enum Test {
    static func profile(_ object: [String:Any]) -> AppleProfile? {
        AppleProfile(try! JSONSerialization.data(withJSONObject:object))
    }

    @MainActor
    static func main() async throws {
        let signIn = "egret.signInWithApple", store = "egret.storeKit"
        let ids = ["productIDs":["coins"]]
        let enabled = profile(["schemaVersion":1,"storeKit":ids,"signInWithApple":[:],"gameCenter":[:]])!
        let shop = profile(["schemaVersion":1,"storeKit":ids])!
        let login = profile(["schemaVersion":1,"signInWithApple":[:]])!
        precondition(shop.productIDs == ["coins"] && !shop.signIn && login.productIDs.isEmpty)
        for bad: [String:Any] in [
            ["schemaVersion":true,"storeKit":ids],["schemaVersion":1,"signInWithApple":["email":true]],
            ["schemaVersion":1,"storeKit":["productIDs":["same","same"]]],
            ["schemaVersion":1,"storeKit":["productIDs":[]]],
            ["schemaVersion":1,"storeKit":["productIDs":["bad/ID"]]],
            ["schemaVersion":1,"storeKit":["productIDs":(0...100).map(String.init)]],
            ["schemaVersion":1,"storeKit":ids,"arbitrary":[:]]
        ] { precondition(profile(bad) == nil) }

        let challenge = #"{"operation":"signIn","nonce":"nonce012345678901","state":"state012345678901"}"#
        let products = #"{"operation":"products"}"#
        let purchase = #"{"operation":"purchase","productID":"coins","appAccountToken":"43a90942-3450-4ed7-8bea-97740d500cf2"}"#
        let transaction = #"{"operation":"finish","transactionID":"93"}"#
        precondition(AppleCommand.parse(signIn,challenge,shop) == nil)
        precondition(AppleCommand.parse(store,products,login) == nil)
        precondition(AppleCommand.parse(store,challenge,enabled) == nil)
        precondition(AppleCommand.parse(signIn,challenge,login) == .signIn(state:"state012345678901",nonce:"nonce012345678901"))
        precondition(AppleCommand.parse(signIn,challenge.replacingOccurrences(of:"nonce0",with:"/"),login) == nil)
        for text in [purchase.replacingOccurrences(of:"coins",with:"other"),
                     purchase.replacingOccurrences(of:"43a9",with:"x"),
                     #"{"operation":"purchase","productID":"coins"}"#,
                     #"{"operation":"products","untrusted":true}"#,
                     #"{"operation":"finish","transactionID":93}"#,
                     #"{"operation":"finish","transactionID":"00093"}"#,
                     #"{"operation":"unfinished","cursor":"18446744073709551616"}"#,
                     #"{"operation":"currentEntitlements","cursor":0}"#] {
            precondition(AppleCommand.parse(store,text,shop) == nil)
        }
        precondition(AppleCommand.parse(store,#"{"operation":"unfinished","cursor":"18446744073709551615"}"#,shop)
            == .page(unfinished:true,after:UInt64.max))

        let mine = UUID(uuidString:"43a90942-3450-4ed7-8bea-97740d500cf2")!
        let other = UUID(uuidString:"11111111-2222-4333-8444-555555555555")!
        let scoped = #"{"operation":"unfinished","appAccountToken":"43a90942-3450-4ed7-8bea-97740d500cf2"}"#
        let foreign = #"{"operation":"currentEntitlements","cursor":"2","appAccountToken":"11111111-2222-4333-8444-555555555555"}"#
        precondition(AppleCommand.parse(store,scoped,shop) == .page(unfinished:true,after:nil,account:mine))
        precondition(AppleCommand.parse(store,foreign,shop) == .page(unfinished:false,after:2,account:other))
        for invalid in [scoped.replacingOccurrences(of:"43a9",with:"n"),
                        scoped.replacingOccurrences(of:"appAccountToken",with:"account"),
                        foreign.replacingOccurrences(of:"11111111-2222-4333-8444-555555555555",with:"00000000-0000-0000-0000-000000000000")] {
            precondition(AppleCommand.parse(store,invalid,shop) == nil)
        }
        var filtered = AppleReceiptPage(after:1,account:mine)
        for id in UInt64(2)...9 { try filtered.include(id,"coins","unrelated",account:other) }
        try filtered.include(10,"coins","missing",account:nil)
        try filtered.include(11,"coins","mine",account:mine)
        let visible = filtered.result(unfinished:true)
        precondition(visible.delivered == [11] && visible.fields["nextCursor"] == nil)
        let publicResult = try visible.json()
        precondition(!publicResult.contains("unrelated") && !publicResult.contains("missing") && !publicResult.contains("appAccountToken"))
        let sample = Data("fixture".utf8)
        let user = try AppleReply.login(challenge:"single-use",state:"single-use",token:sample,code:sample)
        precondition(Set(user.fields.keys) == ["state","identityToken","authorizationCode"])
        for (state,token,code) in [("other",sample,sample),("single-use",Data(),sample),
                                  ("single-use",sample,Data([0xff])),("single-use",sample,Data(count:2049))] {
            do {
                _ = try AppleReply.login(challenge:"single-use",state:state,token:token,code:code)
                preconditionFailure("Invalid authorization response accepted")
            } catch AppleServiceError.unverified {}
        }

        var page = AppleReceiptPage(after:1)
        let signature = String(repeating:"s",count:32000)
        for id: UInt64 in [.max,7,1,6,5,3,3,2,4] { try page.include(id,"coins",signature) }
        let initial = page.result(unfinished:true)
        let json = try initial.json()
        precondition(json.utf8.count > 128000 && initial.delivered == [2,3,4,5] && initial.fields["nextCursor"] as? String == "5")
        precondition(page.result(unfinished:false).delivered.isEmpty)
        var tail = AppleReceiptPage(after:5)
        for id: UInt64 in [.max,6,5,7] { try tail.include(id,"coins",signature) }
        let end = tail.result(unfinished:true)
        precondition(end.fields["nextCursor"] == nil && end.delivered == [6,7,.max])
        do {
            _ = try AppleReceiptPage.fields(1,"coins",String(repeating:"s",count:262145))
            preconditionFailure("Oversize JWS accepted")
        } catch AppleServiceError.tooLarge {}

        let identity = ControlledApple(), payment = ControlledApple()
        var replies: [UInt32:(Bool,String)] = [:]
        let service = EgretAppleServices(profile:enabled,signIn:identity,store:payment) { id,ok,value in
            precondition(replies[id] == nil)
            replies[id] = (ok,value)
        }
        func start(_ id: UInt32, _ action: String, _ json: String) {
            service.dispatchJobs([["id":id,"action":action,"json":json]])
        }
        func wait(_ predicate: () -> Bool) async throws {
            for _ in 0..<2000 {
                if predicate() { return }
                try await Task.sleep(nanoseconds:1_000_000)
            }
            preconditionFailure("Apple bridge callback timed out")
        }
        service.dispatchJobs([NSNull(),true,["id":1.5,"action":store,"json":purchase],["id":true]])
        precondition(replies.isEmpty && payment.commands.isEmpty)
        start(1,store,transaction)
        precondition(replies[1]?.1 == "STORE_KIT_NOT_FOUND" && payment.commands.isEmpty)
        start(2,store,purchase)
        try await wait { replies[2] != nil }
        precondition(replies[2]?.0 == true && payment.commands.count == 1)
        start(3,store,transaction)
        try await wait { replies[3] != nil }
        precondition(payment.commands.last == .finish(93,account:mine))
        start(4,store,transaction)
        precondition(replies[4]?.1 == "STORE_KIT_NOT_FOUND")
        start(5,store,products)
        try await wait { replies[5] != nil }
        precondition(replies[5]?.1 == "STORE_KIT_UNAVAILABLE")
        start(6,store,#"{"operation":"currentEntitlements"}"#)
        try await wait { replies[6] != nil }
        start(7,store,#"{"operation":"finish","transactionID":"94"}"#)
        precondition(replies[7]?.1 == "STORE_KIT_NOT_FOUND")
        start(8,store,#"{"operation":"unfinished"}"#)
        try await wait { replies[8] != nil }
        start(9,store,#"{"operation":"finish","transactionID":"94"}"#)
        try await wait { replies[9] != nil }
        precondition(replies[9]?.0 == true)
        identity.hold = true
        start(10,signIn,challenge)
        try await wait { !identity.commands.isEmpty }
        start(11,store,purchase)
        precondition(replies[11]?.1 == "STORE_KIT_BUSY")
        service.dispatchJobs([["id":10,"cancel":true]])
        start(12,signIn,challenge)
        try await wait { identity.commands.count == 2 }
        service.setSuspended(true)
        identity.hold = false
        try await Task.sleep(nanoseconds:20_000_000)
        precondition(replies[10] == nil && replies[12] == nil)
        service.setSuspended(false)
        try await wait { replies[12] != nil }
        start(13,store,scoped)
        try await wait { replies[13] != nil }
        start(14,store,foreign)
        try await wait { replies[14] != nil }
        start(15,store,#"{"operation":"finish","transactionID":"94"}"#)
        precondition(replies[15]?.1 == "STORE_KIT_NOT_FOUND")
        start(16,store,scoped)
        try await wait { replies[16] != nil }
        start(17,store,#"{"operation":"finish","transactionID":"94"}"#)
        try await wait { replies[17] != nil }
        precondition(payment.commands.last == .finish(94,account:mine))
        payment.hold = true
        start(18,store,products)
        service.close()
        service.close()
        start(19,store,purchase)
        try await Task.sleep(nanoseconds:10_000_000)
        precondition(identity.closed && payment.closed && replies[18] == nil && replies[19] == nil)
        print("Apple bridge profile, validation, pagination, finish, cancellation and lifetime controls passed")
    }
}
