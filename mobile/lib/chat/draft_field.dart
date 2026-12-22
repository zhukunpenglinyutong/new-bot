import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:new_bot_mobile/devices/device.dart';
import 'package:new_bot_mobile/generated/strings.dart';
import 'package:new_bot_mobile/theme.dart';

class DraftField extends StatefulWidget {
  const DraftField({
    super.key,
    required this.thread,
    required this.botName,
    this.onChanged,
    this.status,
    this.actions = const [],
  });
  static BoxConstraints constraintsFor(BoxConstraints viewport) =>
      BoxConstraints(maxHeight: viewport.maxHeight * .45);

  final ValueChanged<String>? onChanged;
  final String? status;
  final List<Widget> actions;
  final Thread thread;
  final String botName;

  @override
  State<DraftField> createState() => _DraftFieldState();
}

class _DraftFieldState extends State<DraftField> {
  late final text = TextEditingController(text: widget.thread.draft);
  final focus = FocusNode();

  @override
  void didUpdateWidget(DraftField oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (text.text != widget.thread.draft) text.text = widget.thread.draft;
  }

  @override
  void dispose() {
    text.dispose();
    focus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (widget.status case final status?)
          Flexible(child: DraftNotice(status)),
        Flexible(
          key: ObjectKey(focus),
          flex: 2,
          child: Row(
            children: [
              Expanded(child: _input(context)),
              ...widget.actions,
              if (widget.actions.isNotEmpty) const SizedBox(width: 10),
            ],
          ),
        ),
      ],
    );
  }

  Widget _input(BuildContext context) {
    final strings = Strings.of(context);
    final soft = Palette.soft.resolveFrom(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 10),
      child: Semantics(
        label: strings.draft,
        child: ListenableBuilder(
          listenable: focus,
          builder: (context, child) => CupertinoTextField(
            controller: text,
            focusNode: focus,
            onChanged:
                widget.onChanged ?? (value) => widget.thread.draft = value,
            style: Font.body.copyWith(color: Palette.ink.resolveFrom(context)),
            placeholder: strings.placeholder(widget.botName),
            placeholderStyle: Font.body.copyWith(color: soft),
            textInputAction: TextInputAction.newline,
            minLines: 1,
            maxLines: 5,
            padding: const EdgeInsets.symmetric(vertical: 13, horizontal: 16),
            decoration: BoxDecoration(
              color: Palette.surface.resolveFrom(context),
              borderRadius: pillRadius,
              border: Border.all(color: Palette.line.resolveFrom(context)),
              boxShadow: cardShadow,
            ),
            suffix: focus.hasFocus
                ? CupertinoButton(
                    padding: EdgeInsets.zero,
                    onPressed: focus.unfocus,
                    child: Icon(
                      CupertinoIcons.keyboard_chevron_compact_down,
                      size: 21,
                      color: soft,
                      semanticLabel: strings.hideKeyboard,
                    ),
                  )
                : null,
          ),
        ),
      ),
    );
  }
}

class DraftNotice extends StatelessWidget {
  const DraftNotice(this.message, {super.key});
  final String message;

  @override
  Widget build(BuildContext context) => SingleChildScrollView(
    padding: const EdgeInsets.symmetric(horizontal: 18),
    child: Semantics(
      liveRegion: true,
      child: Text(message, style: Font.preview),
    ),
  );
}
