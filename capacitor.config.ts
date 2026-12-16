import type { CapacitorConfig } from '@capacitor/cli';

// O APK leva a interface dentro dele (webDir) e abre sem internet.
// appId é a identidade do app no Android: depois da primeira instalação, trocá-lo
// vira outro app, sem atualização por cima.
const config: CapacitorConfig = {
  appId: 'com.israeljulio.music',
  appName: 'Music',
  webDir: 'www',
  // Origem do localStorage da interface; trocar qualquer um dos dois perde os dados salvos.
  server: { androidScheme: 'https', hostname: 'localhost' },
  plugins: {
    // A interface é sempre escura: sem isto, com o celular no tema claro, a hora
    // e a bateria ficam pretas sobre o fundo preto.
    SystemBars: { style: 'DARK', initialViewportFitValueHint: 'cover' },
  },
};

export default config;
