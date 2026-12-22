import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:new_bot_mobile/app.dart';
import 'package:new_bot_mobile/demo/demo.dart';
import 'package:new_bot_mobile/demo/generated/demo_strings.dart';

void main() {
  if (!kDebugMode) throw UnsupportedError('The demo requires a debug build.');
  runApp(const NewBot(home: Demo(), delegates: [DemoStrings.delegate]));
}
