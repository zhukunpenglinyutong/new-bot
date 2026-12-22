import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:new_bot_mobile/app.dart';
import 'package:new_bot_mobile/generated/strings.dart';
import 'package:new_bot_mobile/pairing/phone_home.dart';
import 'package:new_bot_mobile/pairing/phone_transport.dart';
import 'package:new_bot_mobile/runtime/phone_model.dart';
import 'package:new_bot_mobile/runtime/phone_runtime.dart';
import 'package:new_bot_mobile/runtime/phone_scope.dart';
import 'package:new_bot_mobile/storage/phone_store.dart';

void main() => runApp(const _Phone());

class _Phone extends StatefulWidget {
  const _Phone();
  @override
  State<_Phone> createState() => _PhoneState();
}

class _PhoneState extends State<_Phone> {
  late Future<PhoneRuntime> opening = _open();
  PhoneRuntime? runtime;
  late final AppLifecycleListener lifecycle;

  Future<PhoneRuntime> _open() async {
    final store = await PhoneModel.open();
    try {
      final local = PhoneRuntime(store, PhoneModel.reply);
      if (!mounted) {
        local.dispose();
        throw StateError('Phone closed');
      }
      runtime = local;
      return local;
    } catch (_) {
      store.close();
      rethrow;
    }
  }

  @override
  void initState() {
    super.initState();
    lifecycle = AppLifecycleListener(onPause: () => runtime?.stop());
  }

  @override
  void dispose() {
    lifecycle.dispose();
    runtime?.dispose();
    runtime?.store.close();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => FutureBuilder(
    future: opening,
    builder: (context, snapshot) {
      if (snapshot.data case final local?) {
        return PhoneScope(
          runtime: local,
          child: ListenableBuilder(
            listenable: local,
            child: PhoneHome(
              transports: [
                for (final slot in ['', '1', '2', '3']) NativeTransport(slot),
              ],
            ),
            builder: (context, child) => NewBot(
              language: local.store.language,
              home: child ?? const SizedBox.shrink(),
            ),
          ),
        );
      }
      return NewBot(
        home: CupertinoPageScaffold(
          child: SafeArea(
            child: Center(
              child: Builder(
                builder: (context) {
                  final strings = Strings.of(context);
                  if (!snapshot.hasError) {
                    return const SizedBox.shrink();
                  }
                  return ListView(
                    shrinkWrap: true,
                    padding: const EdgeInsets.all(24),
                    children: [
                      Text(
                        snapshot.error is NewerDatabase
                            ? strings.updatePhone
                            : strings.openFailed,
                      ),
                      CupertinoButton(
                        onPressed: () => setState(() => opening = _open()),
                        child: Text(strings.tryAgain),
                      ),
                    ],
                  );
                },
              ),
            ),
          ),
        ),
      );
    },
  );
}
