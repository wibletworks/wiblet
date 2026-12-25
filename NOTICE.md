# Who owns what

**The code.** Copyright © 2026 Jayden Nawotka.

Wiblet is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License, version 3 only, as published by the Free Software Foundation. It is distributed in the hope that it will be useful, but **without any warranty**; without even the implied warranty of merchantability or fitness for a particular purpose. See the [licence](LICENSE) for the details. Its identifier is `AGPL-3.0-only`.

This covers everything in this repository, the guides and the example sites included, except what a site is made of, the brand and other people’s work, named below. The examples’ pictures and letters are part of it, and so are the admin’s icons in [`icons.tsx`](apps/admin/src/ui/icons.tsx).

**What a site is made of.** This is under the MIT licence instead, with the same copyright, so that whoever makes a site owes nobody their code:

- [`starter/blank`](starter/blank), the empty project that people copy to make a site of their own, with its guides: [its licence](starter/blank/LICENSE).
- The files of Wiblet’s that are built into sites, and the types that go with them. They begin with `SPDX-License-Identifier: MIT`, and [the whole list](docs/architecture/33-licensing.md#what-wiblet-builds-into-a-site) is in the licensing chapter: [their licence](apps/server/src/react/LICENSE).

Nothing else is, and the rest stays `AGPL-3.0-only`, the `wiblet` package for developers included.

**The brand.** The Wiblet name, the logos, the crew and the other brand artwork belong to The Wiblet Works. The software licence gives no right to use them, and no public licence is given for any of them. Ask before you reuse or redistribute them. The ones that the admin and the guides’ site show are in [a folder of their own](apps/admin/src/brand/NOTICE.md). The licence’s own terms still let you say truthfully where the code came from.

**Other people’s work.** The packages in [`pnpm-lock.yaml`](pnpm-lock.yaml) and the base images in the [Dockerfile](Dockerfile) belong to their makers and keep their own licences. No copy of anyone else’s code was found in this repository. [What was checked](docs/architecture/33-licensing.md#what-the-first-check-found--25122026) and what wasn’t is written down.

**Pictures and letters in this repository.** Those in [`projects/`](projects) were drawn as code for the example sites. None was found that comes from anywhere else.
