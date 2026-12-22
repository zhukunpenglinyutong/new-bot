import 'package:flutter/foundation.dart';
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:new_bot_mobile/generated/strings.dart';
import 'package:new_bot_mobile/pairing/computer_link.dart';
import 'package:new_bot_mobile/pairing/protocol.dart';
import 'package:new_bot_mobile/theme.dart';

extension ProblemLabel on Problem {
  String label(Strings strings) => switch (this) {
    Problem.invalid => strings.invalidInvite,
    Problem.upgrade => strings.upgrade,
    Problem.revoked => strings.revoked,
    Problem.denied => strings.denied,
    Problem.expired => strings.expired,
    Problem.busy => strings.busy,
    Problem.offline => strings.unavailable,
    Problem.identity => strings.identity,
    Problem.duplicate => strings.duplicate,
    Problem.camera => strings.camera,
    Problem.permission => strings.permission,
    Problem.storage => strings.storage,
  };
}

class ConnectPage extends StatefulWidget {
  const ConnectPage({super.key, required this.link});
  final ComputerLink link;
  @override
  State<ConnectPage> createState() => _ConnectPageState();
}

class _ConnectPageState extends State<ConnectPage> {
  final input = TextEditingController();
  Invitation? invitation;
  Problem? problem;

  @override
  void dispose() {
    input.dispose();
    super.dispose();
  }

  void _check(String text) {
    FocusScope.of(context).unfocus();
    try {
      final value = Invitation.parse(text);
      setState(() {
        invitation = value;
        problem = null;
      });
    } on FormatException {
      setState(() => problem = Problem.invalid);
    }
  }

  Future<void> _scan() async {
    try {
      final text = await widget.link.scan();
      if (mounted && text != null) _check(text);
    } on Problem catch (error) {
      if (mounted) setState(() => problem = error);
    }
  }

  Future<void> _confirm(Invitation invite) async {
    final link = widget.link;
    await link.pair(invite);
    if (!mounted) return;
    if (link.computer != null) {
      Navigator.pop(context, link.computer);
      return;
    }
    setState(() {
      problem = link.problem;
      invitation = null;
      input.clear();
    });
  }

  @override
  Widget build(BuildContext context) {
    final strings = Strings.of(context);
    return ListenableBuilder(
      listenable: widget.link,
      builder: (context, child) {
        final code = widget.link.code;
        return PopScope(
          canPop: code == null,
          child: CupertinoPageScaffold(
            navigationBar: CupertinoNavigationBar(
              automaticallyImplyLeading: false,
              middle: Text(strings.connectComputer),
              leading: CupertinoButton(
                padding: EdgeInsets.zero,
                onPressed: code == null || widget.link.canCancel
                    ? () async {
                        await widget.link.cancelPair();
                        if (context.mounted) Navigator.pop(context);
                      }
                    : null,
                child: Text(strings.cancel),
              ),
            ),
            child: SafeArea(
              child: ListView(
                padding: const EdgeInsets.symmetric(
                  horizontal: 24,
                  vertical: 22,
                ),
                children: [
                  if (code != null) ...[
                    Text(strings.waitForMac, style: Font.body),
                    const SizedBox(height: 30),
                    Text(
                      code,
                      style: Font.title.copyWith(letterSpacing: 6),
                      textAlign: TextAlign.center,
                    ),
                  ] else if (invitation case final invite?) ...[
                    Text(strings.checkMac, style: Font.body),
                    const SizedBox(height: 16),
                    Text(invite.host, style: Font.name),
                    const SizedBox(height: 10),
                    Text(invite.pin, style: Font.detail),
                    const SizedBox(height: 24),
                    CupertinoButton.filled(
                      onPressed: () => _confirm(invite),
                      child: Text(strings.confirmPair),
                    ),
                  ] else ...[
                    Text(strings.pairHelp, style: Font.body),
                    if (defaultTargetPlatform == TargetPlatform.android)
                      Padding(
                        padding: const EdgeInsets.only(top: 10),
                        child: Text(
                          strings.androidServices,
                          style: Font.preview,
                        ),
                      ),
                    const SizedBox(height: 22),
                    CupertinoButton.filled(
                      onPressed: _scan,
                      child: Text(strings.scan),
                    ),
                    const SizedBox(height: 24),
                    CupertinoTextField(
                      controller: input,
                      placeholder: strings.manual,
                      autocorrect: false,
                      enableSuggestions: false,
                      smartDashesType: SmartDashesType.disabled,
                      smartQuotesType: SmartQuotesType.disabled,
                      minLines: 3,
                      maxLines: 5,
                      padding: const EdgeInsets.all(14),
                      style: Font.body.copyWith(
                        color: Palette.ink.resolveFrom(context),
                      ),
                    ),
                    const SizedBox(height: 8),
                    CupertinoButton(
                      onPressed: () => _check(input.text),
                      child: Text(strings.checkInvite),
                    ),
                  ],
                  if (problem case final issue?)
                    Text(
                      issue.label(strings),
                      style: Font.preview.copyWith(
                        color: CupertinoColors.systemRed.resolveFrom(context),
                      ),
                    ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}
