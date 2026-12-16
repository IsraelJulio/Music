# Music

Tocador pessoal das músicas e vídeos do celular, com atualização dentro do próprio app. Interface em Angular + Ionic + Capacitor; reprodução nativa em Kotlin com Media3.

- Encontra sozinho as músicas e os vídeos do aparelho.
- Toca em segundo plano e com a tela bloqueada, com controles na tela de bloqueio, na notificação e no fone.
- Vídeos podem tocar só com o áudio.
- Playlists, favoritos, fila, mais tocadas, busca e timer para dormir.

## Como uma versão chega ao celular

1. Um commit entra na `main`.
2. O [workflow Android](.github/workflows/android.yml) roda lint, testes e build, calcula a versão, assina o APK e publica uma release no GitHub com o APK e o `latest.json`.
3. Ao abrir (ou voltar do segundo plano), o app lê o `latest.json`. Se o `versionCode` publicado for maior que o instalado, aparece o aviso **Atualizar**.
4. O app baixa o APK, confere o sha256 e abre o instalador do Android. O Android sempre pede a confirmação da pessoa e, na primeira vez, a liberação de "instalar apps desconhecidos".

A versão é `MAIOR.MENOR.N`: os dois primeiros números vêm do `package.json` e `N`, que também é o `versionCode`, sobe sozinho a cada publicação.

## Desenvolver

Só precisa de Node 24 e Git. O APK é compilado no GitHub, sem Android Studio, SDK ou JDK na máquina.

```
npm ci
npm start        # abre em http://localhost:4200
npm run lint
npm run test:ci
```

No navegador o app usa uma biblioteca de exemplo e uma reprodução simulada (`src/app/music/music.web.ts`), e a verificação de atualização fica desligada. Som e vídeo de verdade, só no APK.

O workflow [Smoke test](.github/workflows/smoke.yml) abre o app em um emulador Android, toca músicas e vídeos e guarda capturas de tela. Rode pela aba Actions ou enviando um branch `smoke/*`.

Quem tiver JDK 21 e Android SDK pode gerar um APK de teste, que convive com o publicado como "Music (dev)":

```
npm run build && npm run android:sync
cd android && gradlew.bat assembleDebug
```

## Configuração única do repositório

Secrets do GitHub Actions:

| Secret | Conteúdo |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | keystore PKCS12 em base64, com o alias `music` |
| `ANDROID_KEYSTORE_PASSWORD` | senha da keystore |

**Guarde uma cópia da keystore e da senha.** O Android só atualiza por cima um APK assinado pela mesma chave. Sem ela, é preciso desinstalar o app, o que apaga os dados.

O app baixa sem login, então as releases precisam estar em um repositório público. Para manter o código privado:

1. Crie um repositório público só para as releases, com pelo menos um commit.
2. Crie a variável `RELEASES_REPO` com `dono/repositorio`.
3. Crie o secret `RELEASES_TOKEN`: um token fine-grained com permissão *Contents: write* nesse repositório.

Trocar `RELEASES_REPO` depois não alcança os apps já instalados, que continuam consultando o endereço antigo.

## Onde fica cada parte

| Parte | Arquivo |
|---|---|
| Contrato entre a interface e o nativo | `src/app/music/music.plugin.ts` |
| Biblioteca, playlists e player na interface | `src/app/music/` |
| Telas | `src/app/pages/`, `src/app/ui/` |
| Serviço de reprodução, fila, histórico e vídeo | `android/app/src/main/java/com/israeljulio/music/playback/` |
| Busca de arquivos e capas | `android/app/src/main/java/com/israeljulio/music/library/` |
| Verificação de versão | `src/app/core/update.service.ts` |
| Aviso na tela | `src/app/core/update-banner.component.ts` |
| Download e instalação | `android/app/src/main/java/com/israeljulio/music/updates/AppUpdaterPlugin.kt` |
| Versão e assinatura do APK | `android/app/build.gradle` |
| Versão gravada na interface | `tools/build-info.mjs` |
