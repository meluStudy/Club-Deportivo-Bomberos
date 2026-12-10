# Trabajar en el proyecto desde VS Code

Guía para tener la web en tu ordenador, cambiarla con VS Code (y con Claude Code
dentro de VS Code) y consultar la base de datos.

---

## 1. Lo que hay que instalar (una sola vez)

1. **[VS Code](https://code.visualstudio.com/)**.
2. **[Git](https://git-scm.com/downloads)**.
3. **[Node.js 22 LTS](https://nodejs.org/)** (la versión «LTS»).
4. **[Docker Desktop](https://www.docker.com/products/docker-desktop/)**, para
   tener PostgreSQL en tu ordenador sin instalarlo a mano.
5. En VS Code, estas extensiones:
   - **Claude Code**, para seguir trabajando conmigo dentro del editor.
   - **Prisma**, para ver el esquema de la base de datos con colores.
   - **PostgreSQL** (de Microsoft) o **SQLTools**, para consultar la base de datos.

## 2. Descargar el proyecto

En VS Code: *Ver → Paleta de comandos → «Git: Clone»* y pega
`https://github.com/meluStudy/Club-Deportivo-Bomberos`. Elige una carpeta y
ábrela.

O desde la terminal de VS Code (*Terminal → Nueva terminal*):

```bash
git clone https://github.com/meluStudy/Club-Deportivo-Bomberos.git
cd Club-Deportivo-Bomberos
git checkout develop
```

Trabaja siempre sobre `develop` (pruebas). `main` es la web real: solo se
actualiza cuando lo de `develop` está probado.

## 3. Ponerla en marcha en tu ordenador

```bash
# Base de datos local (se queda funcionando en Docker)
docker run -d --name cdb-postgres -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=cdb_dev -p 5432:5432 -v cdb-datos:/var/lib/postgresql/data postgres:16

# Configuración
cp .env.example .env
```

En `.env` cambia la primera línea por:

```bash
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/cdb_dev"
```

y pon un `AUTH_SECRET` cualquiera de 32 caracteres o más. Deja vacías las claves
de Stripe: así los pagos funcionan en modo demostración.

```bash
npm ci               # instala las dependencias
npm run db:deploy    # crea las tablas
npm run db:seed      # carga los datos de ejemplo (cuentas de prueba en /demo)
npm run dev          # arranca la web en http://localhost:3000
```

Cada vez que vuelvas a trabajar: abre Docker Desktop y ejecuta `npm run dev`.

## 4. Ver y tocar la base de datos

### En tu ordenador

```bash
npm run db:studio
```

Abre **Prisma Studio** en el navegador: tablas de socios, pedidos, regalos…
como en una hoja de cálculo. También puedes conectar la extensión PostgreSQL de
VS Code a `localhost:5432`, usuario `postgres`, contraseña `postgres` y base de
datos `cdb_dev`.

### La del servidor (pruebas o producción)

La base de datos del servidor **no se abre a internet**. Se entra por un túnel
SSH, que la trae a tu ordenador mientras la consultas:

1. En Coolify, en la base de datos: *Configuration → Make it publicly available*
   con un puerto, por ejemplo `5433`. Copia el usuario, la contraseña y el
   nombre de la base de datos.
2. En el **cortafuegos de Hostinger** (panel del VPS → *Seguridad → Cortafuegos*)
   **no abras** ese puerto: solo 22, 80, 443 y 8000. Así nadie puede llegar a
   la base de datos desde fuera, solo tú por el túnel.
3. Abre el túnel desde la terminal de VS Code (déjala abierta):

   ```bash
   ssh -N -L 5433:localhost:5433 root@IP_DEL_SERVIDOR
   ```

4. Conecta la extensión PostgreSQL (o Prisma Studio) a `localhost:5433` con los
   datos del paso 1. Con Prisma Studio:

   ```bash
   DATABASE_URL="postgresql://USUARIO:CONTRASEÑA@localhost:5433/BASE" npx prisma studio
   ```

**Cuidado con producción:** lo que cambies ahí lo ven los socios al momento y no
tiene deshacer. Antes de tocar nada a mano, haz una copia de seguridad desde
Coolify, y si puedes, prueba primero en la base de datos de pruebas. Para las
tareas normales (socios, stock, pedidos, regalos) usa el panel de
administración de la web, que deja todo anotado.

## 5. Hacer cambios y publicarlos

1. Cambia el código (tú o con Claude Code) en la rama `develop`.
2. Prueba en `http://localhost:3000`.
3. Si cambiaste el esquema (`prisma/schema.prisma`), crea la migración:

   ```bash
   npx prisma migrate dev --name que-has-cambiado
   ```

4. Sube los cambios:

   ```bash
   git add -A
   git commit -m "Qué has cambiado"
   git push
   ```

5. Coolify publica `develop` en la web de pruebas. Pruébalo allí.
6. Cuando esté bien, pásalo a la web real:

   ```bash
   git checkout main && git merge develop && git push && git checkout develop
   ```

Las migraciones se aplican solas al publicar: no hay que tocar la base de datos
del servidor para eso.

## 6. Nunca subas al repositorio

- El archivo `.env` (ya está excluido): tiene contraseñas y claves.
- Copias de la base de datos ni listados de socios: son datos personales.
