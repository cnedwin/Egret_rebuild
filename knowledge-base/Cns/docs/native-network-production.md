# 原生生产网络配置

[English](../../en/docs/native-network-production.md)

原生项目打包网络配置后，默认可用 HTTPS 和二进制 WSS，游戏还可为每条连接单独启用 UTF-8 文本。工程关闭时会清理所有连接和在途请求。

## 有界 HTTP 契约

`@egret/native-player-network`（及已有 Android 别名）导出的客户端支持 GET、HEAD、POST、PUT、DELETE、OPTIONS。只有 POST 和 PUT 可携带原始请求字节。每个请求或响应正文上限为 4 MiB。PATCH 不在当前共同配置内。可选 `contentType` 使用有界 ASCII 媒体类型及简单参数。

```js
const network = createPlayerNetwork(host.host);
const capabilities = await network.capabilities(host.signal);
const reply = await network.request('https://directory.example.invalid/profile', {
  method: 'PUT',
  bytes: new TextEncoder().encode('{"color":"white"}'),
  contentType: 'application/json; charset=utf-8',
  headers: { Authorization: 'Bearer ' + sessionToken, 'If-Match': revision },
  signal: host.signal
});
if (reply.status === 204) useRevision(reply.headers?.etag);
```

请求头名称不区分大小写。客户端接受 Accept、Accept-Language、Authorization、Cache-Control、If-Match、If-None-Match、If-Modified-Since、If-Unmodified-Since。X-Request-ID、X-API-Key 等自定义名称转成小写后须匹配 `^x-[a-z0-9-]+$`，最多 64 个字符。拒绝 X-Forwarded-For、X-Forwarded-Host、X-Forwarded-Proto、X-Forwarded-Port、X-Real-IP、重复名称与其他请求头。响应元数据只包含实际提供的 Content-Type、Content-Length、Content-Language、ETag、Last-Modified、Cache-Control、Location、Retry-After、WWW-Authenticate，不返回 Set-Cookie。请求及响应头值必须为可打印 ASCII，单值最多 2,048 字符，名称及值总量最多 4,096 字符。各原生提供者独立执行这些限制。响应头使用小写名称，缺失即不可用。HTTP 状态码作为数据返回，HEAD/204/304 的正文为空。旧版提供者可能不返回响应头，且不支持能力查询。

HTTPS 使用系统 TLS 和显式源白名单，同时最多四个在途请求，超时为 12 秒。跳转不会自动触发新请求。游戏可读取 Location，并通过同样的源检查另行请求。HarmonyOS NetworkKit 有时会返回跳转上限错误，无法提供 3xx 响应。

## 按序接收文本

每个项目最多同时使用四条连接。每条连接同时只允许一个等待读取，最多排队 64 条消息。单条二进制消息上限为 1 MiB。连接时设置 `allowText` 可收发单条不超过 256 KiB 的 UTF-8 文本。

```js
const socket = await network.connect('wss://gateway.example.invalid/game', {
  allowText: true, signal: host.signal
});
try {
  await socket.sendText('ready', host.signal);
  for (;;) {
    const message = await socket.receiveText(host.signal);
    if (message.done) break;
    onMessage(message.text);
  }
} finally {
  await socket.close();
}
```

`receiveText()` 返回 `{done:false, text}`，省去额外的字节数组。流结束时返回 `{done:true, code}`。若队首是二进制消息，文本读取会报 `NETWORK_TEXT_REQUIRED` 并保留原消息，可用 `receive()` 读取。这个通用方法仍会返回字节并逐条单独确认。

Android 和 iOS 提供者在可合并确认的文本应答上标注 `ackNext:true`。文本读取成功后，客户端在下次调用任一读取方法时附带 `ackSequence`。原生宿主校验序号后再释放队首并登记新读取。若读取被取消，最近一次确认可安全重试，未交付的消息仍在队首。已交付的最后一条文本在下次读取或连接清理前仍占用一个队列名额。队列溢出会关闭连接。未声明该标记的提供者继续单独确认。游戏操作的结果须以应用层回执为准。

## 显式 WSS 跳转策略

```json
{
  "schemaVersion": 2,
  "origins": ["https://directory.example.invalid", "wss://gateway.example.invalid"],
  "webSocketRedirects": "reject"
}
```

Android 建立 WebSocket 时只允许 HTTP 101，并将 DNS 解析限制在原连接 URI。固定版本 Java-WebSocket 客户端仅拥有该连接端点，不转发重定向或凭据。两个配置版本均报告 `webSocket:true` 和 `webSocketRedirects:"reject"`。已建立的套接字显式关闭时，在 UI 线程外发出 1000 正常协议关闭帧，回收等待读取并拒绝新发送，当前多个关闭请求在本地正常关闭回调后完成。独立的两秒截止时间若未收到回调，则强制回收并以 NETWORK_CLOSE_TIMEOUT 拒绝。此行为不是应用层确认；建连中、取消和关闭会话仍可强制回收。

官方 HarmonyOS SDK 暴露系统证书校验，但未提供 WebSocket 禁跳转或连接前的最终源控制。因此版本 2 严格配置报告 `webSocket:false` 和 `webSocketRedirects:"unavailable"`，在创建任意系统传输之前以 `NETWORK_WSS_REDIRECT_POLICY_UNAVAILABLE` 拒绝建连，不以存在竞争窗口的 HTTPS 预检或不安全回退替代。已有版本 1 保留直连可信 WSS 服务的原行为，报告 `webSocketRedirects:"platform-default"`；该平台的 WSS 最终源隔离仍未成立。需要这一保证的新应用应选择版本 2，在鸿蒙具备经验证的严格传输前使用 HTTPS。本次保留以往直连二进制回显证据，但不将其扩大为跳转隔离结论。

## Apple Foundation 提供者

iOS 使用同一显式源配置与客户端。两种输入配置版本均生成严格的内置配置；省略则仍为离线宿主。运行时独立核对规范 HTTPS/WSS 源，使用临时 NSURLSession 和系统 TLS；HTTPS 在发起后续请求前拒绝所有跳转、WSS 在升级握手完成前拒绝所有跳转提议。报告 `webSocket:true` 及 `webSocketRedirects:"reject"` 仅表示能力准入，不是真机 TLS 证据。原生 HTTP/WSS 所有者执行共享的大小、并发、文本与二进制确认、关闭和取消契约；正常关闭向本地协议层提交 1000 关闭码，等委托的协议关闭回调，2 秒未收到则拒绝。[iOS 打包与测试](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/ios/README.zh-CN.md) · [Apple 任务跳转委托](https://developer.apple.com/documentation/foundation/urlsessiontaskdelegate/urlsession(_:task:willperformhttpredirection:newrequest:completionhandler:)) · [Apple WebSocket 任务](https://developer.apple.com/documentation/foundation/urlsessionwebsockettask)。

iOS Node 回归执行实际严格导出器及共享客户端/邮箱；macOS CI 编译并运行 Foundation 夹具，以受控 HTTPS URLProtocol 和受控套接字任务验证所有权、拒绝跳转及回调行为，不声称实际 TCP/TLS、跳转目标零访问、签名 iPhone 或生产网络通过。这些仍需单独真实设备与网络验收。

## 验证与边界

早期 Node 26.7.0 验证通过了 9 项测试，覆盖旧配置直连、严格配置失败关闭、有界请求元数据、HTTP 方法和状态、取消及二进制顺序。扩展后的 12 项测试在同一 Node 版本上通过。受控客户端按序读取 100 条文本及最终关闭状态，合并确认需要 101 次桥接调用，单独确认需要 201 次。该计数只衡量客户端协议。使用以下命令可复测。

```sh
node --test runtime-sdk/project/network.test.mjs runtime-sdk/project/network-profile.test.mjs runtime-sdk/harmonyos/network/provider.test.mjs
```

Android 提供者使用 JDK 17、API 36、固定 Java-WebSocket 1.6.0/SLF4J 依赖编译通过。严格模式鸿蒙提供者在隔离的未签名 arm64 Release HAP 中使用商业 DevEco 工具链完成编译（34/34 项任务）。本地 Java TLS 回归通过 HTTP 元数据、PUT/HEAD 和向另一已许可回环端点的 WSS 跳转拒绝。首次 Fold7 严格网络夹具显示四块绿，服务端记录六个 HTTP 方法、一次跳转源请求、直接回显前零次意外目标打开及一次直接二进制回显，但显式关闭后对端未报告关闭事件，故该次完整验收失败。本地回环回归复现了旧实现缺少正常关闭的问题，修复后通过，包括两个关闭调用者、对端记录 1000 关闭码、显式关闭时回收等待接收，以及本地对端暂不处理消息触发两秒关闭截止。修复后的 Fold7 Release APK（Android 17、裁剪 V8 15.8.62.52）以源码 4bd1314f9990bae86511d7051d65e695ae033120 重跑，沿用完全相同的导出游戏摘要与播放器 AAR。四个色块像素完全匹配，六种 HTTP 方法通过，许可的跳转源访问一次，另一已许可 WSS 目标在主动直连前打开零次；直连打开、原样回显 [0, 255, 42]、关闭各一次（对端 1000 关闭码，remote=true）。签名 APK 为 64,390,981 字节，SHA-256 8f3199d79b8edf6f5b15105a4d0f2a72842eafe5893227676bf085d68766c493。[真机观察记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/android-native-network-production-20261130.json)。夹具使用两个受控 localhost TLS 监听器及应用专用测试信任配置，未使用互联网服务；不构成真人操作、生产协议、吞吐或鸿蒙真机结论。桌面 JSON 测试依赖和运行步骤参见 [Android 网络验证](https://github.com/cnedwin/Egret_rebuild/tree/main/runtime-sdk/android/network)。

来源：[Java-WebSocket 1.6.0](https://github.com/TooTallNate/Java-WebSocket/tree/v1.6.0)、[Android HTTPS](https://developer.android.com/reference/javax/net/ssl/HttpsURLConnection)、[HarmonyOS NetworkKit WebSocket API](https://developer.huawei.com/consumer/en/doc/harmonyos-references/js-apis-websocket/) 和已安装官方 NetworkKit 声明。未新增产品依赖或协议栈实现。Windows 离线构建工具包采用源码 4bd1314f 生成并核对清单中的全部 1,012 个文件，包括该源码对应的中英文指南以及本地 README 入口。

已接纳的 [Apple CI #651](https://github.com/cnedwin/Egret_rebuild/actions/runs/46401430184/job/141788606010) 通过受控 Foundation HTTPS、二进制 Socket 所有权、重定向拒绝、取消及关闭夹具；不将此视作真实网络 TLS 握手或实体 iPhone 供应器验收。
