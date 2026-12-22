import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:new_bot_mobile/devices/bot_list.dart';
import 'package:new_bot_mobile/pairing/computer_link.dart';
import 'package:new_bot_mobile/pairing/phone_transport.dart';

class PhoneHome extends StatefulWidget {
  const PhoneHome({super.key, required this.transport});
  final PhoneTransport transport;
  @override
  State<PhoneHome> createState() => _PhoneHomeState();
}

class _PhoneHomeState extends State<PhoneHome> {
  late final link = ComputerLink(widget.transport);
  late final AppLifecycleListener lifecycle;
  @override
  void initState() {
    super.initState();
    lifecycle = AppLifecycleListener(
      onPause: link.pause,
      onResume: link.resume,
    );
    unawaited(link.restore());
  }

  @override
  void dispose() {
    lifecycle.dispose();
    link.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: link,
    builder: (context, child) =>
        BotList(computers: [?link.computer], link: link),
  );
}
