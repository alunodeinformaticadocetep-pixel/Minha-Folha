# Folha — suas ideias em ordem

App Folha com visual Atelier Editorial Luxury, perfil só dourado sem moldura, arrastar fluido e rápido.

## O que tem
- Listas com arrastar ⠿ fluido (só transform, 180ms, sem travada)
- Checklist arrastável
- Vários blocos de Notas
- Feitos
- IA com relatório
- Timer editável
- Meu Espaço organizado
- Perfil só dourado, sem moldura, círculo perfeito 40px
- Modo claro Ivory & Gold / escuro Black & Gold / Atelier

## Como usar como repositório no GitHub

### 1. Criar o repositório
1. Abra github.com
2. Clique em **+** no canto superior direito > **New repository**
3. Nome: `folha`
4. Deixe **Public**
5. Marque **Add a README file** se quiser, ou não
6. Clique em **Create repository**

### 2. Subir os arquivos
Opção A - pelo site:
1. Na página do repositório, clique em **Add file** > **Upload files**
2. Arraste `index.html` e `README.md` desta pasta
3. Clique em **Commit changes**

Opção B - pelo terminal:
```bash
git clone https://github.com/alunodeinformaticadocetep-pixel/Minha-Folha.git
cd folha
cp /caminho/para/index.html .
cp /caminho/para/README.md .
git add .
git commit -m "Folha - primeira versão"
git push
```

### 3. Ligar o GitHub Pages
1. No repositório, clique em **Settings**
2. No menu lateral, clique em **Pages**
3. Em **Build and deployment** > **Branch**: escolha `main` e `/ (root)`
4. Clique em **Save**
5. Seu link será: `https://alunodeinformaticadocetep-pixel.github.io/Minha-Folha/`

### 4. Configurar Supabase + Google para esse link
No Supabase > Authentication > URL Configuration:
- Site URL: `https://alunodeinformaticadocetep-pixel.github.io/Minha-Folha/`
- Redirect URLs: adicione o mesmo link

No Google Cloud > OAuth Client:
- Authorized JavaScript origins: `https://alunodeinformaticadocetep-pixel.github.io`
- Authorized redirect URIs: `https://dlaxpnxwigvfnkvzwkhi.supabase.co/auth/v1/callback`

## Arquivos
- `index.html` = app completo (só esse arquivo já funciona)
- `README.md` = este arquivo


## Seu link
- Repositório: https://github.com/alunodeinformaticadocetep-pixel/Minha-Folha
- Site (depois de ligar Pages): https://alunodeinformaticadocetep-pixel.github.io/Minha-Folha/
