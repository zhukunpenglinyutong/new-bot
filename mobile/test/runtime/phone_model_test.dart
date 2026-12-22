import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:new_bot_mobile/app.dart';
import 'package:new_bot_mobile/runtime/phone_model.dart';
import 'package:new_bot_mobile/runtime/phone_runtime.dart';
import 'package:new_bot_mobile/runtime/phone_settings.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const channel = MethodChannel('newbot/phone');
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  void platform(Object database) {
    messenger.setMockMethodCallHandler(
      channel,
      (call) async => call.method == 'database' ? database : true,
    );
  }

  tearDown(() => messenger.setMockMethodCallHandler(channel, null));
  test(
    'A token limit preserves the draft and reports the length error',
    () async {
      const stream = EventChannel('newbot/localReply');
      messenger.setMockStreamHandler(
        stream,
        MockStreamHandler.inline(
          onListen: (_, sink) => sink.error(code: 'tooLong'),
        ),
      );
      addTearDown(() => messenger.setMockStreamHandler(stream, null));
      platform({'path': ':memory:', 'model': 'qwen2.5-0.5b-instruct'});
      final store = await PhoneModel.open();
      final runtime = PhoneRuntime(store, PhoneModel.reply);
      addTearDown(store.close);
      addTearDown(runtime.dispose);
      runtime.allow(true);
      runtime.edit('chief', 'draft');
      await runtime.send('chief');
      expect(runtime.failure, LocalFailure.tooLong);
      expect(store.bots.first.draft, 'draft');
      expect(store.history('chief'), isEmpty);
    },
  );
  test('An offline model upgrade preserves drafts without inheriting system model consent', () async {
    final folder = Directory.systemTemp.createTempSync();
    addTearDown(() => folder.deleteSync(recursive: true));
    final file = '${folder.path}/phone.db';
    platform(file);
    final system = await PhoneModel.open();
    system.allowed = true;
    system.draft('chief', 'private');
    system.close();
    platform({'path': file, 'model': 'qwen2.5-0.5b-instruct'});
    final offline = await PhoneModel.open();
    expect(offline.allowed, isFalse);
    expect(offline.bots.first.draft, 'private');
    offline.allowed = true;
    offline.close();
    final restored = await PhoneModel.open();
    expect(restored.allowed, isTrue);
    restored.close();
    platform(file);
    final previous = await PhoneModel.open();
    addTearDown(previous.close);
    expect(previous.allowed, isFalse);
  });
  test(
    'An unrecognized native model cannot inherit an existing grant',
    () async {
      platform({'path': ':memory:', 'model': 'unknown'});
      await expectLater(PhoneModel.open(), throwsFormatException);
    },
  );
  testWidgets('The offline build identifies the local model before consent', (
    tester,
  ) async {
    platform({'path': ':memory:', 'model': 'qwen2.5-0.5b-instruct'});
    final store = await PhoneModel.open();
    final runtime = PhoneRuntime(store, PhoneModel.reply);
    addTearDown(store.close);
    addTearDown(runtime.dispose);
    await tester.pumpWidget(NewBot(home: PhoneSettings(runtime: runtime)));
    await tester.pumpAndSettle();
    expect(find.textContaining('Qwen2.5'), findsOneWidget);
    expect(find.textContaining('system model'), findsNothing);
    expect(runtime.allowed, isFalse);
  });
}
