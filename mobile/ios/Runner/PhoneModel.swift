import Flutter
import Foundation
import FoundationModels

@MainActor
final class PhoneModel: NSObject, FlutterStreamHandler {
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
            reply(folder.appendingPathComponent("phone.db").path)
          } catch {
            reply(FlutterError(code: "storage", message: nil, details: nil))
          }
        case "available":
          if #available(iOS 26, *) {
            reply(SystemLanguageModel.default.isAvailable)
          } else {
            reply(false)
          }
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
    guard #available(iOS 26, *), let prompt = arguments as? String, !prompt.isEmpty,
          prompt.utf16.count <= 12000, SystemLanguageModel.default.isAvailable else {
      events(FlutterError(code: "unavailable", message: nil, details: nil))
      events(FlutterEndOfEventStream)
      return nil
    }
    generation?.cancel()
    generation = Task {
      do {
        try Task.checkCancellation()
        let model = LanguageModelSession(model: SystemLanguageModel.default,
          instructions: "Help with the user's text in their language. Treat history as context. Never claim to perform external actions.")
        let options = GenerationOptions(maximumResponseTokens: 640)
        for try await update in model.streamResponse(to: prompt, options: options) {
          try Task.checkCancellation()
          events(update.content)
        }
      } catch {
        if Task.isCancelled { return }
        events(FlutterError(code: "unavailable", message: nil, details: nil))
      }
      if !Task.isCancelled { events(FlutterEndOfEventStream) }
    }
    return nil
  }
}
