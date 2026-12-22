import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:new_bot_mobile/devices/device.dart';

void main() {
  late Device phone;
  late Device first;
  late Device second;
  late Connection earlier;
  late Connection later;

  setUp(() {
    phone = Device.phone();
    first = Device.computer(id: 'a', name: 'Mac');
    second = Device.computer(id: 'b', name: 'Mac');
    earlier = first.connect();
    later = second.connect();
  });

  test('Each device and bot owns its draft and reading position even when names match', () {
    final chats = [
      phone.thread(Bot.chief),
      first.thread(Bot.chief),
      second.thread(Bot.chief),
      first.thread(Bot.secretary),
    ];
    for (final (index, chat) in chats.indexed) {
      chat.draft = 'Draft $index';
      chat.scrollOffset = index * 50.0;
    }
    for (final (index, chat) in chats.indexed) {
      expect(chat.draft, 'Draft $index');
      expect(chat.scrollOffset, index * 50);
    }
    expect(Device.phone().thread(Bot.chief).draft, isEmpty);
  });

  test(
    'A delayed response updates only the original computer and bot',
    () async {
      final pending = Completer<Message>();
      final delivery = pending.future.then(earlier.receiver(Bot.chief));
      final visible = second.thread(Bot.chief)..open();
      later.receiver(Bot.chief)(message(1, 'B'));
      visible.draft = 'Week';
      visible.scrollOffset = 145;
      var changes = 0;
      visible.addListener(() => changes++);
      pending.complete(message(1, 'A'));
      await delivery;
      earlier.receiver(Bot.chief)(message(1, 'A'));
      earlier.disconnect();
      expect(changes, 0);
      expect(visible.history.single.text, 'B');
      expect(visible.draft, 'Week');
      expect(visible.scrollOffset, 145);
      expect(second.unread, 0);
      expect(second.isOnline, isTrue);
      expect(first.thread(Bot.chief).history.single.text, 'A');
      expect(first.thread(Bot.secretary).history, isEmpty);
      expect(first.unread, 1);
      expect(first.isOnline, isFalse);
      expect(first.lastSynced, isNotNull);
      expect(phone.thread(Bot.chief).history, isEmpty);
    },
  );

  test('Record IDs and sequence numbers deduplicate out-of-order deliveries per bot', () {
    final receive = earlier.receiver(Bot.chief);
    receive(message(3, 'last'));
    receive(message(1, 'first'));
    receive(message(2, 'middle'));
    receive(message(3, 'changed'));
    receive((id: 'other', sequence: 1, text: 'duplicate', isUser: false));
    receive((id: 'm1', sequence: 4, text: 'duplicate', isUser: false));
    earlier.receiver(Bot.secretary)(message(1, 'other bot'));
    final chat = first.thread(Bot.chief);
    expect(chat.history.map((item) => item.text), ['first', 'middle', 'last']);
    expect(chat.unread, 3);
    expect(first.unread, 4);
    chat.open();
    expect(first.unread, 1);
    chat.close();
    receive(message(1, 'first'));
    expect(first.unread, 1);
  });

  test('Offline drafts survive reconnect and stale callbacks cannot close a new connection', () {
    final stale = earlier.receiver(Bot.chief);
    stale(message(1, 'before'));
    earlier.disconnect();
    final chat = first.thread(Bot.chief)..draft = 'offline';
    stale(message(2, 'offline event'));
    final current = first.connect();
    stale(message(3, 'stale'));
    earlier.disconnect();
    current.receiver(Bot.chief)(message(2, 'after'));
    expect(first.isOnline, isTrue);
    expect(chat.draft, 'offline');
    expect(chat.history.map((item) => item.text), ['before', 'after']);
    expect(first.unread, 2);
  });
}

Message message(int sequence, String text) =>
    (id: 'm$sequence', sequence: sequence, text: text, isUser: false);
