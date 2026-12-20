const PREFIX = 'app:'

export const readStored = (key: string) =>
  localStorage.getItem(PREFIX + key) ?? localStorage.getItem('nengyongbot:' + key)

export const writeStored = (key: string, value: string) => localStorage.setItem(PREFIX + key, value)
