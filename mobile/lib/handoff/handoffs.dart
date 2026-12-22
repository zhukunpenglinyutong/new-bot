import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:new_bot_mobile/storage/phone_store.dart';
import 'package:new_bot_mobile/pairing/computer_link.dart';
import 'package:new_bot_mobile/pairing/protocol.dart';

final class Handoffs extends ChangeNotifier {
  Handoffs(this._store, this.links) {
    for (final link in links) {
      link.addListener(_changed);
    }
    _schedule();
  }
  final HandoffStore _store;
  final List<ComputerLink> links;
  final _missing = <String>{};
  final _working = <String>{};
  final _errors = <String>{};
  bool _disposed = false;
  Timer? _timer;

  List<Handoff> forBot(String bot) => _store.forBot(bot);
  List<Target> get targets => [
    for (final link in links)
      if (link.session case final session?
          when session.recipient != null &&
              session.permissions.contains('handoff'))
        if (link.computer case final computer?)
          for (final bot in link.names.entries)
            (
              pin: computer.id,
              grant: session.grant,
              bot: bot.key,
              label: [
                ?computer.name,
                'Mac · ${computer.id.substring(0, 6)}',
                bot.value,
                ?session.recipient,
              ].join(' · '),
            ),
  ];

  ComputerLink? _find(Target target) => links
      .where(
        (link) =>
            link.computer?.id == target.pin &&
            link.session?.grant == target.grant &&
            link.session?.permissions.contains('handoff') == true &&
            link.names.containsKey(target.bot),
      )
      .firstOrNull;

  ComputerLink? linkFor(Handoff item) => _find(item.target);
  bool missing(Handoff item) => _missing.contains(item.operation);
  bool busy(Handoff item) => _working.contains(item.operation);
  bool failed(Handoff item) => _errors.contains(item.operation);

  void _changed() {
    if (_disposed) return;
    notifyListeners();
    _schedule();
  }

  void _schedule() {
    if (_disposed ||
        _timer != null ||
        !links.any((link) => link.session != null)) {
      return;
    }
    if (!_store.pending().any(
      (item) => !missing(item) && linkFor(item) != null,
    )) {
      return;
    }
    _timer = Timer(const Duration(seconds: 3), () {
      _timer = null;
      unawaited(refresh());
    });
  }

  Future<void> submit(
    String operation,
    String origin,
    Target target,
    String text,
  ) async {
    if (_working.contains(operation)) return;
    if (!targets.contains(target) ||
        _find(target)?.acting != false ||
        text.trim().isEmpty ||
        text.length > 2000) {
      throw Problem.invalid;
    }
    if (!_store.insert(operation, origin, target, text)) return;
    final item = forBot(origin).firstWhere((row) => row.operation == operation);
    await _run(item, 'handoff');
  }

  Future<void> retry(Handoff item) async {
    if (!missing(item) ||
        item.task != null ||
        linkFor(item)?.session?.recipient == null) {
      return;
    }
    await _run(item, 'handoff');
  }

  Future<void> stop(Handoff item) async {
    if (!isPending(item) ||
        item.task == null ||
        linkFor(item)?.session?.permissions.contains('stopTask') != true) {
      return;
    }
    await _run(item, 'stopTask');
  }

  Future<void> refresh() async {
    for (final item in _store.pending()) {
      if (_disposed) return;
      if (!missing(item)) await _run(item, 'lookup');
    }
    _schedule();
  }

  Future<void> _run(Handoff item, String kind) async {
    final link = linkFor(item);
    final operation = item.operation;
    if (link == null || link.acting || !_working.add(operation)) {
      _changed();
      return;
    }
    try {
      _missing.remove(operation);
      if (kind == 'stopTask') _store.stopping(operation);
      if (kind != 'lookup') {
        final answer = await link.act({
          'kind': kind,
          'botId': item.target.bot,
          if (kind == 'handoff') ...{
            'operation': operation,
            'text': item.text,
          } else if (item.task case final task?)
            'taskId': task.id,
        });
        if (answer is! Accepted || _disposed || linkFor(item) != link) return;
      }
      final response = await link.act({
        'kind': 'lookup',
        'botId': item.target.bot,
        'operation': operation,
      });
      if (_disposed || linkFor(item) != link) return;
      if (response is! Receipt || response.operation != operation) {
        throw Problem.invalid;
      }
      if (response.task case final task?) {
        if (item.task != null && task.id != item.task?.id) {
          throw Problem.invalid;
        }
        _store.save(operation, task);
      } else {
        _missing.add(operation);
      }
      _errors.remove(operation);
    } on Exception {
      _errors.add(operation);
    } finally {
      _working.remove(operation);
      _changed();
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _timer?.cancel();
    for (final link in links) {
      link.removeListener(_changed);
    }
    super.dispose();
  }
}
