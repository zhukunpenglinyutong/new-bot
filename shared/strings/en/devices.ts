import { plural } from '../../language'
import type { Strings } from '../../strings'

export const devices: Strings['devices'] = {
  mobile: {
    title: 'Mobile app',
    hint: 'Choose bots and permissions when pairing. Names only by default. Turning this off disconnects phones but keeps pairings.',
    invite: 'Invite iPhone',
    cancel: 'Cancel invitation',
    qr: 'One-time mobile app invitation',
    copy: 'Copy invitation',
    instructions: 'Scan with the app or enter the invitation below. It expires in 2 minutes and works once.',
    requestAccess: 'wants to connect',
    scope:
      'Names only by default. Extra permissions apply to all selected bots (up to 8). Messages and recent chat go to the main model and may incur fees. Tools are disabled.',
    read: 'Read recent chat, tasks and questions',
    send: 'Send text to the main model',
    stopReply: 'Stop replies',
    stopTask: 'Stop tasks',
    decide: 'Handle questions (answers also require send access)',
    approve: 'Allow selected actions',
    request: 'wants to see bot names',
    code: '6-digit code on the phone',
    allow: 'Allow access',
    deny: 'Deny',
    choose: 'Select the bots this phone may see. Messages, chat and tasks stay private.',
    revoke: 'Revoke access',
    revoking: 'Revoke access for this phone?',
    notice: 'The phone will disconnect immediately and need a new invitation to reconnect.',
    browser: 'Browser access',
    unavailable: 'Check your network, Keychain and port availability.',
    expired: 'Invite the phone again. This invitation expired.',
    mismatch: 'The code or selected bots did not match. Connection denied.',
  },
  settings: {
    title: 'Devices',
    intro:
      'This computer is the host: chats, keys and the library stay here. Phones and tablets that connect use the bots on this computer.',
    lanAccess: 'LAN access',
    lanAccessHint: 'When on, phones and tablets on the same Wi-Fi can connect',
    connected: (count) => `Connected devices · ${count}`,
    reconnectNote:
      'Devices disconnect while this computer sleeps or is off; once it wakes up on the same Wi-Fi, they reconnect on their own.',
    turnOffTitle: 'Turn off LAN access?',
    turnOffBody: (online) =>
      `${plural(online, 'connected device')} will disconnect at once. When you turn it back on, they reconnect on their own, no need to scan again.`,
    turnOff: 'Turn off',
    removeTitle: (name) => `Remove "${name}"?`,
    removeBody: 'It disconnects at once. To use it again, scan the code to connect it again.',
    remove: 'Remove',
    removeDevice: (name) => `Remove ${name}`,
    online: 'Online',
    offline: 'Offline',
    disconnected: 'Disconnected',
    lastSeen: (state, time) => `${state} · last seen ${time}`,
    connectNew: 'Connect a new device',
    noNetwork: 'This computer is not on a local network. Connect to Wi-Fi and try again',
    qrLabel: (address) => `QR code for the address ${address}`,
    scan: "Scan with your phone's camera",
    orOpen: "Or open it in your phone's browser",
    copy: 'Copy',
    codeHint:
      'The phone then shows a 4-digit pairing code. Type it into the box that pops up here, and it is connected.',
    warning:
      'A connected device can use every bot on this computer, including having them run commands on it. Connect only your own devices.',
  },
  pairing: {
    title: (name) => `Let "${name}" connect?`,
    body: 'Type the 4-digit pairing code on its screen. Once connected, it can see every chat and put the bots to work.',
    code: 'Pairing code',
    deny: 'Deny',
    allow: 'Allow',
  },
}
