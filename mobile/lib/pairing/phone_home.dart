import 'package:new_bot_mobile/handoff/handoffs.dart';

import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:new_bot_mobile/devices/bot_list.dart';
import 'package:new_bot_mobile/pairing/computer_link.dart';
import 'package:new_bot_mobile/pairing/phone_transport.dart';
import 'package:new_bot_mobile/runtime/phone_scope.dart';

class PhoneHome extends StatefulWidget {
  const PhoneHome({super.key, required this.transports});
  final List<PhoneTransport> transports;
  @override
  State<PhoneHome> createState() => _PhoneHomeState();
}

class _PhoneHomeState extends State<PhoneHome> {
  Handoffs? handoffs;
  final links = <ComputerLink>[];
  late final AppLifecycleListener lifecycle;
  @override
  void initState() {
    super.initState();
    lifecycle = AppLifecycleListener(
      onPause: () {
        for (final link in links) {
          link.pause();
        }
      },
      onResume: () {
        for (final link in links) {
          link.resume();
        }
      },
    );
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (links.isNotEmpty) return;
    final store = PhoneScope.of(context)?.store;
    for (final transport in widget.transports) {
      final link = ComputerLink(
        transport,
        store: store,
        contains: (pin) => links.any((item) => item.computer?.id == pin),
      );
      links.add(link);
      unawaited(link.restore());
    }
    if (store != null) handoffs = Handoffs(store.handoffs, links);
  }

  @override
  void dispose() {
    lifecycle.dispose();
    handoffs?.dispose();
    for (final link in links) {
      link.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: Listenable.merge(links),
    builder: (context, child) => BotList(
      computers: [for (final link in links) ?link.computer],
      links: links,
      handoffs: handoffs,
    ),
  );
}
