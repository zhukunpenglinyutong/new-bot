import 'package:flutter/services.dart';
import 'package:new_bot_mobile/runtime/phone_runtime.dart';
import 'package:new_bot_mobile/storage/phone_store.dart';

abstract final class PhoneModel {
  static const _phone = MethodChannel('newbot/phone');
  static const _reply = EventChannel('newbot/localReply');

  static Future<PhoneStore> open() async {
    final data = await _phone.invokeMethod<Object>('database');
    return switch (data) {
      String path when path.isNotEmpty => PhoneStore.open(path),
      {'path': String path, 'model': 'qwen2.5-0.5b-instruct'}
          when path.isNotEmpty && data.length == 2 =>
        PhoneStore.open(path, engine: LocalEngine.qwen),
      _ => throw const FormatException('Unknown phone database or model'),
    };
  }

  static Future<bool> available() async =>
      await _phone.invokeMethod<bool>('available') == true;

  static Stream<String> reply(String prompt) => _reply
      .receiveBroadcastStream(prompt)
      .map((value) {
        if (value is String && value.length <= 32000) return value;
        throw const FormatException('Invalid response');
      })
      .handleError(
        (Object error) => throw LocalFailure.tooLong,
        test: (error) => error is PlatformException && error.code == 'tooLong',
      );
}
