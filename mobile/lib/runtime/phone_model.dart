import 'package:flutter/services.dart';
import 'package:new_bot_mobile/storage/phone_store.dart';

abstract final class PhoneModel {
  static const _phone = MethodChannel('newbot/phone');
  static const _reply = EventChannel('newbot/localReply');

  static Future<PhoneStore> open() async {
    final path = await _phone.invokeMethod<String>('database');
    if (path == null || path.isEmpty) {
      throw const FormatException('Invalid phone storage');
    }
    return PhoneStore.open(path);
  }

  static Future<bool> available() async =>
      await _phone.invokeMethod<bool>('available') == true;

  static Stream<String> reply(String prompt) =>
      _reply.receiveBroadcastStream(prompt).map((value) {
        if (value is String && value.length <= 32000) return value;
        throw const FormatException('Invalid response');
      });
}
