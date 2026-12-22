import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:new_bot_mobile/pairing/protocol.dart';

void main() {
  test(
    'Both runtimes reject old, incomplete, duplicate or overprivileged frames',
    () {
      final examples = jsonDecode(
        File('../docs/mobile-protocol.json').readAsStringSync(),
      );
      if (examples is! List<Object?>) fail('Expected the protocol examples');
      for (final example in examples) {
        if (example case {'valid': bool valid, 'frame': Object frame}) {
          if (valid) {
            expect(parseFrame(frame), isNotNull);
          } else {
            expect(
              () => parseFrame(frame),
              throwsFormatException,
              reason: frame.toString(),
            );
          }
        } else {
          fail('Invalid protocol example');
        }
      }
    },
  );
  test(
    'A mobile invitation binds a private address, a public key and one nonce',
    () {
      final pin = base64Url.encode(List.filled(32, 0)).replaceAll('=', '');
      final nonce = base64Url.encode(List.filled(16, 0)).replaceAll('=', '');
      final invite = 'NB1 192.168.1.3 $pin $nonce';
      expect(Invitation.parse(invite).host, '192.168.1.3');
      for (final bad in [
        'http://192.168.1.3:4317',
        invite.replaceFirst('NB1', 'NB2'),
        invite.replaceFirst('192.168.1.3', 'example.org'),
        invite.replaceFirst('192.168.1.3', '8.8.8.8'),
        invite.replaceFirst(pin, 'short'),
        '${invite}a',
      ]) {
        expect(() => Invitation.parse(bad), throwsFormatException);
      }
    },
  );
}
