# Configure3D demo assets

Configure3D includes local copies of selected Khronos glTF Sample Assets for merchant demo/testing. They are never silently published to a merchant product; a merchant explicitly chooses one from Demo Gallery and can then publish it like any other GLB.

| Demo | Source | License | Purpose |
| --- | --- | --- | --- |
| Toy Car | Khronos glTF Sample Assets / ToyCar | CC0-1.0 | PBR, clearcoat, transmission, sheen, multiple cameras |
| Animated Fox | Khronos glTF Sample Assets / Fox | CC0-1.0 + CC-BY-4.0 components | Animation controls (Survey/Walk/Run) |
| Materials Variants Shoe | Khronos glTF Sample Assets / MaterialsVariantsShoe | CC-BY-4.0, © 2021 Shopify | Native KHR_materials_variants demonstration |
| Avocado | Khronos glTF Sample Assets / Avocado | CC0-1.0 | Textured PBR model |

Source repository: https://github.com/KhronosGroup/glTF-Sample-Assets

Attribution-required assets remain attributed here and in the in-app demo gallery. Do not remove this file when distributing the demo assets.

## Performance optimization

The bundled demo GLBs are optimized with glTF Transform using Meshopt geometry compression and WebP textures capped at 1024px. Scene structure, Fox animations, and `KHR_materials_variants` on the shoe are preserved.
