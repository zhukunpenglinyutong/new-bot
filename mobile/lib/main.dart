import 'package:flutter/widgets.dart';
import 'package:new_bot_mobile/app.dart';
import 'package:new_bot_mobile/pairing/phone_home.dart';
import 'package:new_bot_mobile/pairing/phone_transport.dart';

void main() => runApp(NewBot(home: PhoneHome(transport: IosTransport())));
