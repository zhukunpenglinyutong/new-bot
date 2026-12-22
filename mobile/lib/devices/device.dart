import 'package:flutter/foundation.dart';

final class Device extends ChangeNotifier {
  Device.phone() : id = 'phone', name = null, isLocal = true;
  Device.mac(this.id) : name = null, isLocal = false;
  Device.computer({required this.id, required String this.name})
    : isLocal = false;

  final String id;
  String? name;
  int running = 0;
  int decisions = 0;

  void refresh(int active, int pending) {
    running = active;
    decisions = pending;
    _lastSynced = DateTime.now().toUtc();
    notifyListeners();
  }

  void discardExcept(Iterable<String> shared) {
    for (final item in _threads.entries) {
      if (!shared.contains(item.key)) item.value._discard();
    }
  }

  void clearShared() {
    for (final thread in _threads.values) {
      thread.load(thread.draft, const []);
    }
    running = 0;
    decisions = 0;
    notifyListeners();
  }

  final bool isLocal;
  final _threads = <String, Thread>{};
  Connection? _connection;
  DateTime? _lastSynced;

  Thread thread(Bot bot) => _threads.putIfAbsent(bot.id, Thread._);
  bool get isOnline => _connection != null;
  DateTime? get lastSynced => _lastSynced;
  int get unread => _threads.values.fold(0, (sum, chat) => sum + chat.unread);

  Connection connect() {
    if (isLocal) throw StateError('Only computers have connections.');
    final connection = Connection._(this);
    _connection = connection;
    _lastSynced = DateTime.now().toUtc();
    notifyListeners();
    return connection;
  }

  void _receive(Connection source, Bot bot, Message message) {
    if (_connection != source || !thread(bot)._receive(message)) return;
    _lastSynced = DateTime.now().toUtc();
    notifyListeners();
  }

  void _disconnect(Connection source) {
    if (_connection != source) return;
    _connection = null;
    notifyListeners();
  }

  @override
  void dispose() {
    _connection = null;
    for (final thread in _threads.values) {
      thread.dispose();
    }
    super.dispose();
  }
}

final class Connection {
  Connection._(this._device);
  final Device _device;

  ValueChanged<Message> receiver(Bot bot) =>
      (message) => _device._receive(this, bot, message);

  void disconnect() => _device._disconnect(this);
}

final class Bot {
  const Bot(this.id, this.name);
  final String id;
  final String name;
  static const chief = Bot('chief', '');
  static const secretary = Bot('secretary', '');
  static const values = [chief, secretary];
}

typedef Message = ({String id, int sequence, String text, bool isUser});

final class Thread extends ChangeNotifier {
  Thread._();

  String draft = '';
  double scrollOffset = 0;
  List<Message> _history = const [];
  int _unread = 0;
  bool _isOpen = false;

  List<Message> get history => _history;
  int get unread => _unread;

  int? _lastSequence;
  void sync(String input, List<Message> messages) {
    final previous = _lastSequence;
    if (previous != null && !_isOpen) {
      _unread += messages
          .where((item) => !item.isUser && item.sequence > previous)
          .length;
    }
    _lastSequence = messages.lastOrNull?.sequence ?? previous ?? 0;
    load(input, messages);
  }

  void _discard() {
    _lastSequence = null;
    _unread = 0;
    scrollOffset = 0;
    load('', const []);
  }

  void load(String input, List<Message> messages) {
    draft = input;
    _history = List.unmodifiable(messages);
    notifyListeners();
  }

  void open() {
    _isOpen = true;
    _unread = 0;
    notifyListeners();
  }

  void close() {
    _isOpen = false;
    notifyListeners();
  }

  bool _receive(Message message) {
    if (_history.any(
      (item) => item.id == message.id || item.sequence == message.sequence,
    )) {
      return false;
    }
    final messages = [..._history, message]
      ..sort((left, right) => left.sequence.compareTo(right.sequence));
    _history = List.unmodifiable(messages);
    if (!_isOpen && !message.isUser) _unread++;
    notifyListeners();
    return true;
  }
}
