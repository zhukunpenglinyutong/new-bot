import 'dart:async';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:new_bot_mobile/devices/device.dart';
import 'package:new_bot_mobile/pairing/phone_transport.dart';
import 'package:new_bot_mobile/pairing/protocol.dart';

final class ComputerLink extends ChangeNotifier {
  ComputerLink(this._transport);
  final PhoneTransport _transport;
  Device? _computer;
  Device? get computer => _computer;
  Connection? _online;
  Pairing? _pairing;
  StreamSubscription<Frame>? _stream;
  StreamIterator<String>? _pending;
  bool get canCancel => _pending != null;
  Future<void> cancelPair() async => _pending?.cancel();
  Timer? _retry;
  int _attempt = 0;
  int _generation = 0;
  bool _disposed = false;
  bool _paused = false;
  Map<String, String> _names = const {};
  Map<String, String> get names => _names;
  Problem? _problem;
  Problem? get problem => _problem;
  String? _code;
  String? get code => _code;
  bool _busy = false;
  bool get busy => _busy;
  bool get canReconnect =>
      _pairing != null &&
      _problem != Problem.identity &&
      _problem != Problem.upgrade;
  Future<String?> scan() => _transport.scan();

  Future<void> restore() async {
    if (_busy || _computer != null) return;
    _busy = true;
    _problem = null;
    try {
      final saved = await _transport.read();
      if (saved != null && !_disposed) _attach(saved);
    } on Exception {
      _problem = Problem.storage;
    } finally {
      _busy = false;
      if (!_disposed) notifyListeners();
    }
  }

  bool get needsUnlock => _computer == null && _problem == Problem.storage;

  Future<void> pair(Invitation invite) async {
    if (_busy || _computer != null || needsUnlock) return;
    _busy = true;
    _problem = null;
    final digits = Random.secure().nextInt(1000000).toString().padLeft(6, '0');
    final pending = StreamIterator(_transport.pair(invite, digits));
    _pending = pending;
    _code = digits;
    notifyListeners();
    try {
      if (!await pending.moveNext()) return;
      final token = pending.current;
      _pending = null;
      notifyListeners();
      await pending.cancel();
      final saved = Pairing(invite.host, invite.pin, token);
      try {
        await _transport.save(saved);
      } on Exception {
        try {
          await _transport.forget(saved);
        } on Problem {
          throw Problem.storage;
        }
        throw Problem.storage;
      }
      if (!_disposed) _attach(saved);
    } on Problem catch (error) {
      _problem = error;
    } finally {
      _busy = false;
      _pending = null;
      _code = null;
      if (!_disposed) notifyListeners();
    }
  }

  void _attach(Pairing pairing) {
    _pairing = pairing;
    _computer = Device.mac(pairing.pin);
    reconnect();
  }

  void _stop() {
    _generation++;
    _retry?.cancel();
    unawaited(_stream?.cancel());
    _stream = null;
    _online?.disconnect();
    _online = null;
    _names = const {};
  }

  void reconnect() {
    final pairing = _pairing;
    if (pairing == null || _paused || _disposed || !canReconnect) return;
    _stop();
    final generation = _generation;
    _problem = null;
    var next = 0;
    _stream = _transport
        .watch(pairing)
        .listen(
          (frame) {
            if (generation != _generation) return;
            if (frame is Snapshot) {
              if (frame.sequence < next) return;
              if (frame.sequence != next) {
                _failed(Problem.invalid);
                return;
              }
              next++;
              _online ??= _computer?.connect();
              _names = frame.bots;
              _attempt = 0;
              notifyListeners();
              return;
            }
            _failed(frame is Failure ? frame.error : Problem.invalid);
          },
          onError: (Object error) {
            if (generation == _generation) {
              _failed(error is Problem ? error : Problem.offline);
            }
          },
          onDone: () {
            if (generation == _generation) _failed(Problem.offline);
          },
        );
    notifyListeners();
  }

  void _failed(Problem issue) {
    _stop();
    _problem = issue;
    if (issue == Problem.revoked) {
      _pairing = null;
      unawaited(_erase());
    } else if (issue == Problem.offline && !_paused) {
      _retry = Timer(Duration(seconds: 1 << min(_attempt++, 5)), reconnect);
    }
    notifyListeners();
  }

  Future<bool> _erase() async {
    try {
      await _transport.remove();
      return true;
    } on Exception {
      _problem = Problem.storage;
      if (!_disposed) notifyListeners();
      return false;
    }
  }

  Future<bool> forget() async {
    if (_busy) return false;
    final saved = _pairing;
    final online = _online != null;
    _busy = true;
    _stop();
    notifyListeners();
    var confirmed = saved == null;
    if (saved != null && online) {
      try {
        await _transport.forget(saved);
        confirmed = true;
      } on Problem catch (error) {
        confirmed = error == Problem.revoked;
      }
    }
    if (await _erase()) {
      _pairing = null;
      _computer?.dispose();
      _computer = null;
      _problem = null;
    }
    _busy = false;
    if (!_disposed) notifyListeners();
    return confirmed;
  }

  void pause() {
    _paused = true;
    _stop();
    if (_pairing != null) _problem ??= Problem.offline;
    notifyListeners();
  }

  void resume() {
    _paused = false;
    if (_busy) return;
    if (needsUnlock) {
      unawaited(restore());
      return;
    }
    reconnect();
  }

  @override
  void dispose() {
    _disposed = true;
    unawaited(cancelPair());
    _stop();
    _computer?.dispose();
    super.dispose();
  }
}
