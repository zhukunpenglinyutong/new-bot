import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

void phoneTestHost() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() {
    final messenger =
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(
      const MethodChannel('newbot/phone'),
      (call) async => call.method == 'database' ? ':memory:' : false,
    );
    messenger.setMockMethodCallHandler(
      const MethodChannel('newbot/pairing'),
      (call) async => null,
    );
  });
}
