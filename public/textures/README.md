# Material Maker PBR Textures (`public/textures/`)

HydroTwin SAR generates tileable procedural **albedo**, **normal**, and **roughness** PBR textures at runtime for five core architectural & natural surfaces:

| Material Key | Surface (UZ) | Folder |
| --- | --- | --- |
| `roof_tile` | Tom cherepitsasi | `public/textures/roof_tile/` |
| `wood` | Yog'och | `public/textures/wood/` |
| `stone` | Tosh | `public/textures/stone/` |
| `concrete` | Beton | `public/textures/concrete/` |
| `wet_soil` | Ho'l tuproq | `public/textures/wet_soil/` |

## Material Maker'dan eksport qilish va almashtirish tartibi

1. Material Maker'da kerakli materialni (masalan, Roof Tiles, Wood Planks, Cobblestone/Stone, Concrete, Wet Soil) oching va **Export -> PBR (Albedo, Normal OpenGL, Roughness)** qiling.
2. Eksport qilingan fayllarni quyidagi papkaga qo'ying:
   - `public/textures/roof_tile/albedo.png`
   - `public/textures/roof_tile/normal.png`
   - `public/textures/roof_tile/roughness.png`
   *(Xuddi shu tartibda `wood/`, `stone/`, `concrete/`, `wet_soil/` uchun ham.)*
3. `public/textures/manifest.json` faylida `overrides` ichiga yoqing (bu brauzerda yo'q fayllarga 404 so'rov yubormasdan avtomatik yuklash uchun xizmat qiladi):

```json
{
  "version": 1,
  "overrides": {
    "roof_tile": {
      "albedo": "roof_tile/albedo.png",
      "normal": "roof_tile/normal.png",
      "roughness": "roof_tile/roughness.png"
    },
    "wood": true
  }
}
```

- `true` qiymati avtomatik `<key>/albedo.png`, `<key>/normal.png`, `<key>/roughness.png` fayllarini yuklaydi.
- Faqat bitta kanalni (masalan, `normal`) ko'rsatsangiz, qolgan kanallar procedural generator orqali qoladi.
- `albedo` avtomatik `SRGBColorSpace`, `normal` va `roughness` esa `NoColorSpace` (linear) sifatida yuklanadi.
