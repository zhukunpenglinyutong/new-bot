import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:new_bot_mobile/runtime/phone_runtime.dart';
import 'package:new_bot_mobile/storage/phone_store.dart';

void main() {
  late PhoneStore store;
  late PhoneRuntime runtime;
  late StreamController<String> stream;
  late List<String> prompts;
  setUp(() {
    store = PhoneStore.open(':memory:');
    prompts = [];
    stream = StreamController<String>();
    runtime = PhoneRuntime(store, (prompt) {
      prompts.add(prompt);
      return stream.stream;
    });
    runtime.edit('chief', 'A');
  });
  tearDown(() async {
    runtime.dispose();
    unawaited(stream.close());
    store.close();
  });
  test(
    'Refusing access blocks both chat and a short task and keeps the draft',
    () async {
      await runtime.send('chief');
      await runtime.send('chief', task: true);
      expect(prompts, isEmpty);
      expect(store.bots.first.draft, 'A');
    },
  );
  test('Only a complete response commits the original turn and clears its matching draft', () async {
    runtime.allow(true);
    runtime.edit('secretary', 'private');
    store.saveBot(id: 'chief', name: 'First', duty: 'organize', memory: 'blue');
    final turn = runtime.send('chief', task: true);
    stream.add('one');
    await Future<void>.delayed(Duration.zero);
    expect(runtime.partial, 'one');
    expect(store.history('chief'), isEmpty);
    runtime.edit('chief', 'next');
    stream.add('one two');
    unawaited(stream.close());
    await turn;
    expect(prompts.single, contains('blue'));
    expect(prompts.single, contains('organize'));
    expect(prompts.single, isNot(contains('private')));
    expect(store.history('chief').last.text, 'one two');
    expect(store.bots.first.draft, 'next');
  });
  test(
    'Revocation cancels generation and suppresses stale output and retries',
    () async {
      runtime.allow(true);
      final turn = runtime.send('chief');
      await Future<void>.delayed(Duration.zero);
      runtime.allow(false);
      stream.add('late');
      await turn;
      await runtime.send('chief');
      expect(stream.hasListener, isFalse);
      expect(prompts, hasLength(1));
      expect(store.history('chief'), isEmpty);
      expect(store.bots.first.draft, 'A');
      expect(store.allowed, isFalse);
    },
  );
  test(
    'Long past replies cannot permanently block the next local message',
    () async {
      runtime.allow(true);
      store.finish('chief', 'very old', 'z' * 12000);
      store.finish('chief', 'recent', 'received');
      runtime.dispose();
      runtime = PhoneRuntime(store, (prompt) {
        prompts.add(prompt);
        return Stream.value('answer');
      });
      await runtime.send('chief');
      expect(prompts.single, isNot(contains('very old')));
      expect(prompts.single, contains('received'));
      expect(store.history('chief'), hasLength(6));
      runtime.edit('chief', 'z' * 12001);
      await runtime.send('chief');
      expect(runtime.failure, LocalFailure.tooLong);
      expect(prompts, hasLength(1));
      expect(store.bots.first.draft, hasLength(12001));
    },
  );
  test(
    'An unavailable local model never retries with another recipient',
    () async {
      runtime.allow(true);
      final turn = runtime.send('chief');
      stream.addError(Exception());
      await turn;
      expect(prompts, hasLength(1));
      expect(runtime.failure, isNotNull);
      expect(store.bots.first.draft, 'A');
    },
  );
}
