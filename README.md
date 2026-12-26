# Livery Studio

Pinte texturas e liveries com o modelo 3D do lado. O que você pinta no UV aparece no modelo, e o que você aplica no modelo vira uma camada no UV. Roda no Windows, sem Blender nem Photoshop.

![Modelo 3D na esquerda e a textura com o UV na direita](docs/tela.png)

## Baixar

Baixe o `Livery_Studio.exe` em [Releases](../../releases/latest) e abra. Não precisa instalar. Na primeira vez ele se prepara sozinho em `%LOCALAPPDATA%\LiveryStudio`, e depois abre direto.

O programa não tem assinatura digital, então o Windows pode mostrar "O Windows protegeu o computador". Clique em **Mais informações** e depois em **Executar assim mesmo**.

## O que faz

- Abre modelos GLB, GLTF, OBJ e FBX, de carro ou de qualquer outra coisa.
- Mostra **Modelo 3D**, **Modelo 3D + Arte** ou só **Arte**.
- Desenha todos os polígonos do UV por cima da textura. A malha não sai na exportação.
- Coloca uma imagem, uma camada ou outro documento em cima do modelo, dobrando nas quinas e recortando no UV.
- Pinta direto no modelo com a cor do editor.
- Tem um editor de arte completo, com camadas, máscaras, texto, filtros e PSD.
- Exporta PNG até 8K e salva o projeto inteiro num arquivo `.livery`.

## Como usar

1. **Abrir modelo**. Em GLTF e OBJ, selecione junto o `.bin`, o `.mtl` e as texturas.
2. Em **Modelo**, confira o material e o mapa UV. Em carros de GTA V e FiveM, a livery (sign) costuma ser o **UV 2**. Arquivos `.yft` precisam ser exportados pra GLB antes, por exemplo no Blender com o Sollumz.
3. Pinte no UV, ou clique em **Aplicar no modelo** e arraste a arte em cima do 3D.
4. **Exportar textura**.

No modelo, o botão direito gira, a roda dá zoom e o botão do meio move.

## Compilar

Precisa de Linux (ou WSL), Node 22, Rust pelo `rustup`, `git`, `curl`, `unzip` e `nsis`. O primeiro passo compila o editor de arte, demora e usa perto de 10 GB de memória, contando a de troca.

```sh
npm ci
npm run editor   # baixa o PhotoCraft, aplica as mudanças e compila
npm run build    # monta dist/web
npm start        # abre em http://127.0.0.1:8899
npm run pack     # monta a pasta do Windows em dist/Livery Studio
npm run exe      # junta tudo em dist/Livery_Studio.exe
```

`npm test` faz o teste completo num Chrome instalado. Pra compilar no próprio GitHub, abra **Actions > Compilar > Run workflow** e baixe o resultado no fim.

| Pasta | O que tem |
| --- | --- |
| `src/` | Tela, modelo 3D e aplicação da arte no UV (three.js) |
| `editor/` | Mudanças feitas no PhotoCraft: a ligação com o 3D e a malha do UV |
| `desktop/` | Janela do Windows (Electron) e licenças |
| `scripts/`, `tests/` | Compilação e teste |

## Créditos e licença

O código deste repositório usa a licença [MIT](LICENSE).

O editor de arte é uma versão modificada do [PhotoCraft](https://github.com/storytold/photocraft), da equipe ArtCraft, sob MIT ou Apache 2.0. O programa também usa three.js, three-mesh-bvh, ag-psd, fflate, Lucide, Inter, JetBrains Mono e Electron. Os textos estão em [`desktop/licencas`](desktop/licencas).

Este projeto não é um produto do ArtCraft, da Adobe, da Rockstar Games nem do FiveM, e não tem ligação com eles.

## English

Livery Studio is a Windows app for painting textures and vehicle liveries with the UV map and a live 3D model side by side. Paint on the UV and the model updates; drop art on the model and it becomes a layer, already cut to the UV. It opens GLB, GLTF, OBJ and FBX. The interface is in Brazilian Portuguese. Download it from [Releases](../../releases/latest).
