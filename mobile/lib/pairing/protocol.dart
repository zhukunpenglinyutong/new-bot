import 'package:new_bot_mobile/pairing/session.dart';

import 'dart:convert';

const request = {
  'versions': [3, 2, 1],
  'capability': 'botNames',
};
const _invalid = FormatException('Invalid mobile protocol');
final _identifier = RegExp(r'^[a-zA-Z0-9_-]{1,40}$');

bool _opaque(String text, int size) {
  if (text.length != size || !RegExp(r'^[A-Za-z0-9_-]+$').hasMatch(text)) {
    return false;
  }
  return base64Url
          .encode(base64Url.decode(base64Url.normalize(text)))
          .replaceAll('=', '') ==
      text;
}

bool _local(String host) {
  final numbers = host.split('.').map(int.tryParse).nonNulls.toList();
  if (numbers.length != 4 ||
      numbers.join('.') != host ||
      numbers.any((value) => value < 0 || value > 255)) {
    return false;
  }
  return host == '127.0.0.1' ||
      numbers.first == 10 ||
      numbers.first == 192 && numbers[1] == 168 ||
      numbers.first == 172 && numbers[1] >= 16 && numbers[1] <= 31;
}

class Invitation {
  const Invitation._(this.host, this.pin, this.nonce);
  final String host;
  final String pin;
  final String nonce;

  factory Invitation.parse(String text) {
    if (text.length > 128) throw _invalid;
    if (text.trim().split(RegExp(r'\s+')) case [
      'NB1',
      final host,
      final pin,
      final nonce,
    ]) {
      if (_local(host) && _opaque(pin, 43) && _opaque(nonce, 22)) {
        return Invitation._(host, pin, nonce);
      }
    }
    throw _invalid;
  }
}

class Pairing {
  const Pairing(this.host, this.pin, this.token);
  final String host;
  final String pin;
  final String token;
  factory Pairing.decode(String data) {
    if (jsonDecode(data) case {
      'version': 1,
      'host': String host,
      'pin': String pin,
      'token': String token,
    }) {
      if (_local(host) && _opaque(pin, 43) && _opaque(token, 43)) {
        return Pairing(host, pin, token);
      }
    }
    throw _invalid;
  }
  String encode() =>
      jsonEncode({'version': 1, 'host': host, 'pin': pin, 'token': token});
}

sealed class Frame {}

class Grant extends Frame {
  Grant(this.token);
  final String token;
}

class Removed extends Frame {}

class Receipt extends Frame {
  Receipt(this.operation, this.task);
  final String operation;
  final Progress? task;
}

class Accepted extends Frame {
  Accepted(this.ref);
  final String ref;
}

class Snapshot extends Frame {
  Snapshot(this.sequence, this.bots, [this.session]);
  final Session? session;
  final int sequence;
  final Map<String, String> bots;
}

enum Problem implements Exception {
  invalid,
  upgrade,
  revoked,
  expired,
  denied,
  offline,
  busy,
  identity,
  storage,
  duplicate,
  camera,
  permission,
}

class Failure extends Frame {
  Failure(this.error);
  final Problem error;
}

Frame parseFrame(Object? input) {
  if (input is! Map<String, dynamic>) throw _invalid;
  switch (input) {
    case {'kind': 'error', 'error': String error} when input.length == 2:
      for (final known in [
        Problem.invalid,
        Problem.upgrade,
        Problem.revoked,
        Problem.expired,
        Problem.denied,
        Problem.offline,
        Problem.busy,
      ]) {
        if (known.name == error) return Failure(known);
      }
      throw _invalid;
    case {'kind': 'receipt', 'operation': String operation, 'task': final task}
        when input.length == 3 && RegExp(r'^[a-f0-9]{32}$').hasMatch(operation):
      return Receipt(operation, task == null ? null : progress(task));
    case {'kind': 'accepted', 'ref': String ref}
        when input.length == 2 && ref.isNotEmpty && ref.length <= 100:
      return Accepted(ref);
    case {
          'kind': 'session',
          'protocol': 2 || 3,
          'seq': int sequence,
          'bots': List<Object?> rows,
          'grant': String _,
          'permissions': List<Object?> _,
          'threads': List<Object?> _,
        }
        when input.length == (input['protocol'] == 3 ? 8 : 7):
      final snapshot = parseFrame({
        'kind': 'bots',
        'protocol': 1,
        'botNames': 1,
        'seq': sequence,
        'bots': rows,
      });
      if (snapshot is! Snapshot) throw _invalid;
      return Snapshot(
        sequence,
        snapshot.bots,
        decodeSession(input, snapshot.bots.keys),
      );
    case {'kind': 'removed'} when input.length == 1:
      return Removed();
    case {'kind': 'grant', 'protocol': 1, 'botNames': 1, 'token': String token}
        when input.length == 4 && _opaque(token, 43):
      return Grant(token);
    case {
          'kind': 'bots',
          'protocol': 1,
          'botNames': 1,
          'seq': int sequence,
          'bots': List<Object?> rows,
        }
        when input.length == 5 &&
            sequence >= 0 &&
            sequence <= 9007199254740991 &&
            rows.length <= 256:
      final names = <String, String>{};
      for (final row in rows) {
        if (row case {'id': String id, 'name': String name}
            when row is Map<String, dynamic> &&
                row.length == 2 &&
                _identifier.hasMatch(id) &&
                name.isNotEmpty &&
                name.length <= 40 &&
                !names.containsKey(id)) {
          names[id] = name;
        } else {
          throw _invalid;
        }
      }
      return Snapshot(sequence, Map.unmodifiable(names));
    default:
      throw _invalid;
  }
}
