Fabric instances on the new calendar versions get starter mods that actually exist.

## Fixed

- Fabric instances on 26.x no longer ask for Legacy Fabric API, a project that only ships for 1.3-1.12.2, so creating one stops logging `Starter mod legacy-fabric-api could not be installed`.
- Fabric 1.13 instances no longer request a Fabric API build that exists on neither the Fabric nor the Legacy Fabric branch.

## Changed

- The starter mod set compares Minecraft versions instead of parsing `1.<minor>`, so calendar releases such as 26.3 are treated as modern and get Fabric API, Mod Menu and Sodium. Fabric 1.14-1.16 keeps Fabric API and Mod Menu, and older versions keep Legacy Fabric API only where it is published.
