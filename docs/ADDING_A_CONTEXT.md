# Add another workflow or activity context

Keep definitions in `src/<context>/workflows/` and `src/<context>/activities/`. Give the context its own contracts and business services when needed. For activity dependencies, bind its providers in the runtime composition. The mailbox example binds its provider ports lazily when a registered handler needs them. Add fixtures and mock providers under `demo/` and automated tests under `test/`.

Decide which worker deployment should execute the new definitions after reviewing its workload, capacity, and ownership. A worker that already meets the placement requirements can register the new types in its manifest. A workload that needs independent scaling or isolation gets its own worker manifest and Deployment, plus an entry in the catalog. Define defaults in `src/routing/defaults.ts` after you have a worker that can serve them.

Use `npm run inspect:workers` and `npm run inspect:queues -- <workflow|activity> <type>` to check the placement, then build the affected worker. Put browser-safe graph metadata in `src/<context>/presentation/` if the workflow needs a fixed visualization, and register it in the viewer.

[Architecture](ARCHITECTURE.md) · [Capacity and observability](OBSERVABILITY.md)
