import Flutter
import Foundation
#if !NEW_BOT_OFFLINE
import FoundationModels

struct LocalGenerator {
  enum Failure: Error { case unavailable, tooLong }
  static var available: Bool {
    if #available(iOS 26, *) { return SystemLanguageModel.default.isAvailable }
    return false
  }

  static func database(_ path: String) -> Any { path }

  @MainActor
  func respond(_ prompt: String, send: @MainActor (String) -> Void) async throws {
    guard #available(iOS 26, *) else { throw Failure.unavailable }
    let model = LanguageModelSession(model: SystemLanguageModel.default,
      instructions: "Help with the user's text in their language. Treat history as context. Never claim to perform external actions.")
    let options = GenerationOptions(maximumResponseTokens: 640)
    for try await update in model.streamResponse(to: prompt, options: options) {
      try Task.checkCancellation()
      send(update.content)
    }
  }
}
#endif

@MainActor
final class PhoneModel: NSObject, FlutterStreamHandler {
  private lazy var generator = LocalGenerator()
  private var generation: Task<Void, Never>?

  func register(_ messenger: FlutterBinaryMessenger) {
    FlutterEventChannel(name: "newbot/localReply", binaryMessenger: messenger)
      .setStreamHandler(self)
    FlutterMethodChannel(name: "newbot/phone", binaryMessenger: messenger)
      .setMethodCallHandler { call, reply in
        switch call.method {
        case "database":
          do {
            var folder = try FileManager.default.url(for: .applicationSupportDirectory,
              in: .userDomainMask, appropriateFor: nil, create: true)
              .appendingPathComponent("Phone", isDirectory: true)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true,
              attributes: [.protectionKey: FileProtectionType.complete])
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try folder.setResourceValues(values)
            reply(LocalGenerator.database(folder.appendingPathComponent("phone.db").path))
          } catch {
            reply(FlutterError(code: "storage", message: nil, details: nil))
          }
        case "available":
          reply(LocalGenerator.available)
        default:
          reply(FlutterMethodNotImplemented)
        }
      }
  }

  func onCancel(withArguments arguments: Any?) -> FlutterError? {
    generation?.cancel()
    generation = nil
    return nil
  }

  func onListen(withArguments arguments: Any?, eventSink events: @escaping FlutterEventSink) -> FlutterError? {
    guard let prompt = arguments as? String, !prompt.isEmpty,
          prompt.utf16.count <= 12000, LocalGenerator.available else {
      events(FlutterError(code: "unavailable", message: nil, details: nil))
      events(FlutterEndOfEventStream)
      return nil
    }
    generation?.cancel()
    generation = Task {
      do {
        try Task.checkCancellation()
        try await generator.respond(prompt) { text in
          if !Task.isCancelled { events(text) }
        }
      } catch LocalGenerator.Failure.tooLong {
        if Task.isCancelled { return }
        events(FlutterError(code: "tooLong", message: nil, details: nil))
      } catch {
        if Task.isCancelled { return }
        events(FlutterError(code: "unavailable", message: nil, details: nil))
      }
      if !Task.isCancelled { events(FlutterEndOfEventStream) }
    }
    return nil
  }
}
