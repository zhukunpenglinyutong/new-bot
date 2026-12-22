import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:new_bot_mobile/devices/device.dart';
import 'package:new_bot_mobile/storage/phone_store.dart';

enum LocalFailure { permission, unavailable, storage, tooLong, interrupted }

final class PhoneRuntime extends ChangeNotifier {
  PhoneRuntime(this.store, this._generate) {
    for (final profile in store.bots) {
      phone
          .thread(Bot(profile.id, profile.name))
          .load(profile.draft, store.history(profile.id));
    }
  }
  final PhoneStore store;
  final Device phone = Device.phone();
  final Stream<String> Function(String) _generate;
  List<Bot> get bots => store.bots.map((row) => Bot(row.id, row.name)).toList();
  String? active;
  String? failureBot;
  LocalFailure? failure;
  String partial = '';
  StreamIterator<String>? _generation;
  bool _revoked = false;
  bool get allowed => !_revoked && store.allowed;

  void allow(bool enabled) {
    if (!enabled) {
      _revoked = true;
      stop();
    }
    store.allowed = enabled;
    _revoked = !enabled;
    failure = null;
    notifyListeners();
  }

  void language(String? language) {
    store.language = language;
    notifyListeners();
  }

  void saveBot(String? id, String name, String duty, String memory) {
    store.saveBot(
      id: id ?? DateTime.now().microsecondsSinceEpoch.toString(),
      name: name,
      duty: duty,
      memory: memory,
    );
    notifyListeners();
  }

  void edit(String id, String text) {
    final thread = phone.thread(Bot(id, ''));
    thread.draft = text;
    try {
      store.draft(id, text);
      if (failureBot == id && failure != null) {
        failure = null;
        notifyListeners();
      }
    } on Exception {
      _failed(id, LocalFailure.storage);
    }
  }

  void _failed(String id, LocalFailure issue) {
    failureBot = id;
    failure = issue;
    notifyListeners();
  }

  Future<void> send(String id, {bool task = false}) async {
    if (active != null) return;
    final thread = phone.thread(Bot(id, ''));
    final input = thread.draft;
    if (input.trim().isEmpty) return;
    if (!allowed) return _failed(id, LocalFailure.permission);
    final bot = store.bots.singleWhere((row) => row.id == id);
    final history = thread.history.reversed.take(6).toList().reversed.toList();
    String encode() => jsonEncode({
      'task': task
          ? 'Complete the short writing task. Return only the result.'
          : 'Reply to the latest message.',
      'name': bot.name,
      'duty': bot.duty,
      'memory': bot.memory,
      'history': history
          .map(
            (message) => {message.isUser ? 'user' : 'assistant': message.text},
          )
          .toList(),
      'message': input,
    });
    var prompt = encode();
    while (prompt.length > 12000 && history.isNotEmpty) {
      history.removeRange(0, history.length >= 2 ? 2 : 1);
      prompt = encode();
    }
    if (prompt.length > 12000) return _failed(id, LocalFailure.tooLong);
    active = id;
    failure = null;
    partial = '';
    notifyListeners();
    if (active != id || !allowed) return;
    final generation = StreamIterator(_generate(prompt));
    _generation = generation;
    try {
      while (await generation.moveNext()) {
        if (_generation != generation || !allowed) return;
        partial = generation.current;
        notifyListeners();
      }
      if (_generation != generation || !allowed) return;
      if (partial.trim().isEmpty) throw LocalFailure.unavailable;
      try {
        store.finish(id, input, partial);
        thread.load(
          thread.draft == input ? '' : thread.draft,
          store.history(id),
        );
      } on Exception {
        throw LocalFailure.storage;
      }
    } on Object catch (error) {
      if (_generation == generation) {
        _failed(id, error is LocalFailure ? error : LocalFailure.unavailable);
      }
    } finally {
      if (_generation == generation) {
        _generation = null;
        active = null;
        partial = '';
        notifyListeners();
      }
    }
  }

  void stop() {
    final id = active;
    if (id == null) return;
    unawaited(_generation?.cancel());
    _generation = null;
    active = null;
    partial = '';
    _failed(id, LocalFailure.interrupted);
  }

  @override
  void dispose() {
    unawaited(_generation?.cancel());
    _generation = null;
    phone.dispose();
    super.dispose();
  }
}
