import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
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
  Future<Frame> act(Pairing pairing, Map<String, Object> action);
}

class NativeTransport implements PhoneTransport {
  NativeTransport([String slot = ''])
    : _channel = MethodChannel('newbot/pairing$slot'),
      _connection = EventChannel('newbot/connection$slot'),
      _actions = EventChannel('newbot/action$slot');
  final MethodChannel _channel;
  final EventChannel _connection;
  final EventChannel _actions;
  @override
  Future<Frame> act(Pairing pairing, Map<String, Object> action) => _frames(
    'action',
    pairing.host,
    pairing.pin,
    token: pairing.token,
    fields: action,
  ).firstWhere((_) => true, orElse: () => throw Problem.offline);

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
      fields: {
        'phone': defaultTargetPlatform == TargetPlatform.android
            ? 'Android'
            : 'iPhone',
        'code': code,
        'invite': invitation.nonce,
      },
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
    ).firstWhere((_) => true, orElse: () => throw Problem.offline);
    if (frame is! Removed) throw Problem.invalid;
  }

  Stream<Frame> _frames(
    String operation,
    String host,
    String pin, {
    String? token,
    Map<String, Object> fields = const {},
  }) {
    final arguments = {
      'operation': operation,
      'host': host,
      'pin': base64.encode(base64Url.decode(base64Url.normalize(pin))),
      'body': jsonEncode(
        operation == 'action' ? fields : {...request, ...fields},
      ),
      'token': ?token,
    };
    return (operation == 'action' ? _actions : _connection)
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
