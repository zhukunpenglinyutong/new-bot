import Flutter
import Security
import UIKit

@MainActor
final class PhonePairing {
  private var scanner: AnyObject?

  func register(_ messenger: FlutterBinaryMessenger) {
    for slot in ["", "1", "2", "3"] { registerSlot(slot, messenger) }
  }

  private func registerSlot(_ slot: String, _ messenger: FlutterBinaryMessenger) {
    FlutterEventChannel(name: "newbot/action" + slot, binaryMessenger: messenger)
      .setStreamHandler(MobileConnection())
    FlutterEventChannel(name: "newbot/connection" + slot, binaryMessenger: messenger)
      .setStreamHandler(MobileConnection())
    let channel = FlutterMethodChannel(name: "newbot/pairing" + slot, binaryMessenger: messenger)
    channel.setMethodCallHandler { [self] call, result in
      switch call.method {
      case "read", "save", "remove":
        keychain(call, slot: slot, result: result)
      case "scan":
        guard #available(iOS 16, *), scanner == nil else {
          result(FlutterError(code: "camera", message: nil, details: nil))
          return
        }
        let reader = InvitationScanner { [weak self] value in
          self?.scanner = nil
          result(value)
        }
        scanner = reader
        reader.start()
      default:
        result(FlutterMethodNotImplemented)
      }
    }
  }

  private func keychain(_ call: FlutterMethodCall, slot: String, result: FlutterResult) {
    let query: [CFString: Any] = [
      kSecClass: kSecClassGenericPassword,
      kSecAttrService: "newbot.mobile.pairing",
      kSecAttrAccount: "computer" + slot,
    ]
    let failure = FlutterError(code: "storage", message: nil, details: nil)
    switch call.method {
    case "read":
      var read = query
      read[kSecReturnData] = true
      var item: CFTypeRef?
      let status = SecItemCopyMatching(read as CFDictionary, &item)
      if status == errSecItemNotFound { return result(nil) }
      guard status == errSecSuccess, let data = item as? Data,
            let text = String(data: data, encoding: .utf8) else { return result(failure) }
      result(text)
    case "save":
      guard let text = call.arguments as? String, text.utf8.count <= 1024 else { return result(failure) }
      var item = query
      item[kSecValueData] = Data(text.utf8)
      item[kSecAttrAccessible] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
      result(SecItemAdd(item as CFDictionary, nil) == errSecSuccess ? nil : failure)
    case "remove":
      let status = SecItemDelete(query as CFDictionary)
      result(status == errSecSuccess || status == errSecItemNotFound ? nil : failure)
    default:
      result(FlutterMethodNotImplemented)
    }
  }
}
