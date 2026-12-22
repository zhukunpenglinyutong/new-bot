import 'package:flutter/foundation.dart';
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:new_bot_mobile/generated/strings.dart';
import 'package:new_bot_mobile/runtime/phone_model.dart';
import 'package:new_bot_mobile/runtime/phone_runtime.dart';
import 'package:new_bot_mobile/storage/phone_store.dart';
import 'package:new_bot_mobile/theme.dart';

class PhoneSettings extends StatefulWidget {
  const PhoneSettings({super.key, required this.runtime});
  final PhoneRuntime runtime;
  @override
  State<PhoneSettings> createState() => _PhoneSettingsState();
}

class _PhoneSettingsState extends State<PhoneSettings> {
  final available = PhoneModel.available();
  bool failed = false;
  void _change(VoidCallback update) {
    try {
      update();
      setState(() => failed = false);
    } on Exception {
      setState(() => failed = true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = Strings.of(context);
    final runtime = widget.runtime;
    return CupertinoPageScaffold(
      navigationBar: CupertinoNavigationBar(
        middle: Text(strings.phoneSettings),
      ),
      child: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            Text(strings.localModel, style: Font.name),
            const SizedBox(height: 8),
            Text(switch (runtime.store.engine) {
              LocalEngine.system => strings.localHint,
              LocalEngine.qwen => strings.qwenHint,
            }, style: Font.preview),
            if (defaultTargetPlatform == TargetPlatform.android)
              Padding(
                padding: const EdgeInsets.only(top: 10),
                child: Text(strings.androidServices, style: Font.preview),
              ),
            const SizedBox(height: 12),
            FutureBuilder(
              future: available,
              builder: (context, state) => Row(
                children: [
                  Expanded(
                    child: Text(
                      state.connectionState == ConnectionState.waiting
                          ? strings.connecting
                          : state.data == true
                          ? strings.localReady
                          : strings.localUnavailable,
                      style: Font.body,
                    ),
                  ),
                  Semantics(
                    label: strings.localModel,
                    child: CupertinoSwitch(
                      value: runtime.allowed,
                      onChanged: runtime.allowed || state.data == true
                          ? (value) => _change(() => runtime.allow(value))
                          : null,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 30),
            Text(strings.language, style: Font.name),
            for (final option in <String?, String>{
              null: strings.system,
              'zh': strings.chinese,
              'en': strings.english,
            }.entries)
              CupertinoButton(
                padding: EdgeInsets.zero,
                onPressed: () => _change(() => runtime.language(option.key)),
                child: Row(
                  children: [
                    Expanded(child: Text(option.value)),
                    if (runtime.store.language == option.key)
                      const Icon(CupertinoIcons.checkmark),
                  ],
                ),
              ),
            if (failed) Text(strings.localError),
          ],
        ),
      ),
    );
  }
}

class EditBot extends StatefulWidget {
  const EditBot({
    super.key,
    required this.runtime,
    this.profile,
    this.initialName = '',
  });
  final PhoneRuntime runtime;
  final Profile? profile;
  final String initialName;
  @override
  State<EditBot> createState() => _EditBotState();
}

class _EditBotState extends State<EditBot> {
  late final name = TextEditingController(text: widget.initialName);
  late final duty = TextEditingController(text: widget.profile?.duty);
  late final memory = TextEditingController(text: widget.profile?.memory);
  bool failed = false;
  @override
  void dispose() {
    name.dispose();
    duty.dispose();
    memory.dispose();
    super.dispose();
  }

  void _save() {
    try {
      widget.runtime.saveBot(
        widget.profile?.id,
        name.text.trim(),
        duty.text.trim(),
        memory.text.trim(),
      );
      Navigator.pop(context);
    } on Exception {
      setState(() => failed = true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = Strings.of(context);
    return CupertinoPageScaffold(
      navigationBar: CupertinoNavigationBar(
        middle: Text(
          widget.profile == null ? strings.createBot : strings.editBot,
        ),
        trailing: ListenableBuilder(
          listenable: name,
          builder: (context, child) => CupertinoButton(
            padding: EdgeInsets.zero,
            onPressed: name.text.trim().isEmpty ? null : _save,
            child: Text(strings.save),
          ),
        ),
      ),
      child: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            for (final entry in {
              name: strings.botName,
              duty: strings.duty,
              memory: strings.memory,
            }.entries) ...[
              Text(entry.value, style: Font.name),
              const SizedBox(height: 8),
              CupertinoTextField(
                controller: entry.key,
                placeholder: entry.value,
                maxLength: entry.key == name ? 40 : 1200,
                minLines: entry.key == name ? 1 : 4,
                maxLines: entry.key == name ? 1 : 10,
                padding: const EdgeInsets.all(12),
              ),
              const SizedBox(height: 20),
            ],
            if (failed) Text(strings.localError),
          ],
        ),
      ),
    );
  }
}
