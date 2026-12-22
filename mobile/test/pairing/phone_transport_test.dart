import 'dart:convert';

import 'package:flutter/foundation.dart';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:new_bot_mobile/pairing/phone_transport.dart';
import 'package:new_bot_mobile/pairing/protocol.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  const methods = MethodChannel('newbot/pairing');
  const connection = EventChannel('newbot/connection');
  final transport = NativeTransport();
  final pin = base64Url.encode(List.filled(32, 1)).replaceAll('=', '');
  final token = base64Url.encode(List.filled(32, 2)).replaceAll('=', '');
  final nonce = base64Url.encode(List.filled(16, 3)).replaceAll('=', '');
  final invite = Invitation.parse('NB1 192.168.1.3 $pin $nonce');
  final pairing = Pairing(invite.host, pin, token);

  tearDown(() {
    messenger.setMockMethodCallHandler(methods, null);
    messenger.setMockStreamHandler(connection, null);
  });

  test(
    'A pairing round-trips through the keychain and can be removed',
    () async {
      String? item;
      messenger.setMockMethodCallHandler(methods, (call) async {
        switch (call.method) {
          case 'save':
            if (call.arguments case String value) {
              item = value;
            } else {
              fail('Expected encoded keychain data');
            }
          case 'read':
            return item;
          case 'remove':
            item = null;
          default:
            fail('Unexpected call');
        }
        return null;
      });
      expect(await transport.read(), isNull);
      await transport.save(pairing);
      expect((await transport.read())?.encode(), pairing.encode());
      await transport.remove();
      expect(await transport.read(), isNull);
    },
  );

  test(
    'Camera denial is distinct from unsupported hardware and cancellation',
    () async {
      String? issue = 'permission';
      messenger.setMockMethodCallHandler(methods, (call) async {
        expect(call.method, 'scan');
        if (issue case final code?) throw PlatformException(code: code);
        return null;
      });
      await expectLater(transport.scan(), throwsA(Problem.permission));
      issue = 'camera';
      await expectLater(transport.scan(), throwsA(Problem.camera));
      issue = null;
      expect(await transport.scan(), isNull);
    },
  );

  for (final platform in [TargetPlatform.android, TargetPlatform.iOS]) {
    test(
      'The transport sends the correct platform on $platform and keeps the grant out of request bodies',
      () async {
        debugDefaultTargetPlatformOverride = platform;
        addTearDown(() => debugDefaultTargetPlatformOverride = null);
        final sent = <String>[];
        messenger.setMockStreamHandler(
          connection,
          MockStreamHandler.inline(
            onListen: (arguments, events) {
              if (arguments case {
                'operation': String action,
                'body': String body,
                'host': String host,
                'pin': String identity,
              }) {
                expect(host, invite.host);
                expect(identity, base64.encode(List.filled(32, 1)));
                expect(body, isNot(contains(token)));
                final json = jsonDecode(body);
                if (action == 'pair') {
                  expect(arguments, isNot(contains('token')));
                  expect(json, {
                    ...request,
                    'invite': nonce,
                    'phone': platform == TargetPlatform.android
                        ? 'Android'
                        : 'iPhone',
                    'code': '123456',
                  });
                } else {
                  expect(arguments, containsPair('token', token));
                  expect(json, request);
                }
                final response = switch (action) {
                  'pair' => {
                    'kind': 'grant',
                    'protocol': 1,
                    'botNames': 1,
                    'token': token,
                  },
                  'bots' => {
                    'kind': 'bots',
                    'protocol': 1,
                    'botNames': 1,
                    'seq': 0,
                    'bots': <Object>[],
                  },
                  'forget' => {'kind': 'removed'},
                  _ => fail('Unexpected operation'),
                };
                sent.add(action);
                events.success(utf8.encode(jsonEncode(response)));
              } else {
                fail('Malformed channel arguments');
              }
            },
          ),
        );
        expect(await transport.pair(invite, '123456').first, token);
        expect(await transport.watch(pairing).first, isA<Snapshot>());
        await transport.forget(pairing);
        expect(sent, ['pair', 'bots', 'forget']);
      },
    );
  }
  test(
    'An empty response reports a lost receipt, including when unpairing',
    () async {
      const actions = EventChannel('newbot/action');
      final empty = MockStreamHandler.inline(
        onListen: (arguments, events) => events.endOfStream(),
      );
      messenger.setMockStreamHandler(actions, empty);
      addTearDown(() => messenger.setMockStreamHandler(actions, null));
      messenger.setMockStreamHandler(connection, empty);
      await expectLater(
        transport.act(pairing, {'kind': 'lookup'}),
        throwsA(Problem.offline),
      );
      await expectLater(transport.forget(pairing), throwsA(Problem.offline));
    },
  );
  test('Bad bytes, rejected credentials and failed identity checks never yield bot names', () async {
    final replies = [
      (MockStreamHandlerEventSink sink) =>
          sink.success(Uint8List.fromList([255])),
      (MockStreamHandlerEventSink sink) =>
          sink.success(utf8.encode('{"kind":"error","error":"revoked"}')),
      (MockStreamHandlerEventSink sink) => sink.error(code: 'identity'),
    ];
    messenger.setMockStreamHandler(
      connection,
      MockStreamHandler.inline(
        onListen: (_, events) => replies.removeAt(0)(events),
      ),
    );
    for (final expected in [
      Problem.invalid,
      Problem.revoked,
      Problem.identity,
    ]) {
      await expectLater(transport.watch(pairing).first, throwsA(expected));
    }
  });
}
