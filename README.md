# Montanha Coop — Android

Protótipo original de escalada 3D para Android, feito em Godot 4.4.1.

## Estado desta primeira versão
- Cenário 3D low-poly criado com primitivas, sem assets pesados.
- Personagem 3D com movimento, pulo e mecânica inicial de agarrar parede.
- Controles touchscreen na tela.
- Pipeline GitHub Actions para exportar APK Android arm64.

## Compilação
O workflow **Build Android APK** executa automaticamente a cada push na branch `main` ou manualmente em Actions. O APK será publicado como artefato do workflow.

> Este é um protótipo inicial, não contém multiplayer online ainda. O foco inicial é validar movimentação, escalada e desempenho no Android. Multiplayer, cordas, clima e física social entram nas próximas etapas.
