import 'dart:async';
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:new_bot_mobile/pairing/protocol.dart';

abstract interface class PhoneTransport {
  Future<Pairing?> read();
  Future<void> save(Pairing pairing);
  Future<void> remove();
  Future<String?> scan();
  Stream<String> pair(Invitation invitation, String code);
  Stream<Frame> watch(Pairing pairing);
  Future<void> forget(Pairing pairing);
}

class IosTransport implements PhoneTransport {
  static const _channel = MethodChannel('newbot/pairing');
  static const _connection = EventChannel('newbot/connection');

  @override
  Future<Pairing?> read() async {
    final data = await _channel.invokeMethod<String>('read');
    return data == null ? null : Pairing.decode(data);
  }

  @override
  Future<void> save(Pairing pairing) =>
      _channel.invokeMethod<void>('save', pairing.encode());
  @override
  Future<void> remove() => _channel.invokeMethod<void>('remove');
  @override
  Future<String?> scan() async {
    try {
      return await _channel.invokeMethod<String>('scan');
    } on PlatformException catch (error) {
      throw error.code == 'permission' ? Problem.permission : Problem.camera;
    }
  }

  @override
  Stream<String> pair(Invitation invitation, String code) {
    return _frames(
      'pair',
      invitation.host,
      invitation.pin,
      fields: {'phone': 'iPhone', 'code': code, 'invite': invitation.nonce},
    ).map((frame) {
      if (frame is Grant) return frame.token;
      throw Problem.invalid;
    });
  }

  @override
  Stream<Frame> watch(Pairing pairing) =>
      _frames('bots', pairing.host, pairing.pin, token: pairing.token);
  @override
  Future<void> forget(Pairing pairing) async {
    final frame = await _frames(
      'forget',
      pairing.host,
      pairing.pin,
      token: pairing.token,
    ).first;
    if (frame is! Removed) throw Problem.invalid;
  }

  Stream<Frame> _frames(
    String operation,
    String host,
    String pin, {
    String? token,
    Map<String, String> fields = const {},
  }) {
    final arguments = {
      'operation': operation,
      'host': host,
      'pin': base64.encode(base64Url.decode(base64Url.normalize(pin))),
      'body': jsonEncode({...request, ...fields}),
      'token': ?token,
    };
    return _connection
        .receiveBroadcastStream(arguments)
        .map((data) {
          if (data is! Uint8List) throw Problem.invalid;
          try {
            final frame = parseFrame(jsonDecode(utf8.decode(data)));
            if (frame is Failure) throw frame.error;
            return frame;
          } on FormatException {
            throw Problem.invalid;
          }
        })
        .handleError((Object error) {
          if (error is! PlatformException) throw error;
          throw switch (error.code) {
            'identity' => Problem.identity,
            'invalid' => Problem.invalid,
            _ => Problem.offline,
          };
        });
  }
}
