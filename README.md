# Music

App Android em Angular + Ionic + Capacitor, com atualização dentro do próprio app.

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

No navegador a verificação de atualização fica desligada. Recursos nativos só funcionam no APK.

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
| Verificação de versão | `src/app/core/update.service.ts` |
| Aviso na tela | `src/app/core/update-banner.component.ts` |
| Download e instalação | `android/app/src/main/java/com/israeljulio/music/updates/AppUpdaterPlugin.kt` |
| Versão e assinatura do APK | `android/app/build.gradle` |
| Versão gravada na interface | `tools/build-info.mjs` |
