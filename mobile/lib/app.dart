import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_localizations/flutter_localizations.dart'
    show GlobalWidgetsLocalizations;
import 'package:new_bot_mobile/generated/strings.dart';
import 'package:new_bot_mobile/theme.dart';

class NewBot extends StatelessWidget {
  const NewBot({
    super.key,
    required this.home,
    this.language,
    this.delegates = const [],
  });

  final Widget home;
  final String? language;
  final List<LocalizationsDelegate<Object>> delegates;

  @override
  Widget build(BuildContext context) => CupertinoApp(
    locale: switch (language) {
      final value? => Locale(value),
      null => null,
    },
    debugShowCheckedModeBanner: false,
    onGenerateTitle: (context) => Strings.of(context).appName,
    supportedLocales: Strings.supportedLocales,
    localizationsDelegates: [
      ...delegates,
      GlobalCupertinoLocalizations.delegate,
      GlobalWidgetsLocalizations.delegate,
      Strings.delegate,
    ],
    theme: const CupertinoThemeData(
      primaryColor: Palette.accent,
      scaffoldBackgroundColor: Palette.canvas,
    ),
    home: home,
  );
}
