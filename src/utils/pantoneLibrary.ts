export type PantoneFamilyId =
  | 'all'
  | 'yellow'
  | 'orange'
  | 'red'
  | 'pink'
  | 'purple'
  | 'blue'
  | 'teal'
  | 'green'
  | 'earth'
  | 'neutral'
  | 'dtf_test';

export type PantoneChartPresetId =
  | 'pekat_stabilo_45'
  | 'roll_45_full'
  | 'compact_a4'
  | 'standard_a3'
  | 'jumbo_roll';

export type PantoneBackgroundStyle = 'card_badges' | 'white_sheet' | 'swatches_only';

export interface PantoneSwatch {
  code: string;
  family: Exclude<PantoneFamilyId, 'all'>;
  hex: string;
  popular?: boolean;
  cmykOverride?: string;
}

export interface PantoneFamilyMeta {
  id: PantoneFamilyId;
  label: string;
}

export const PANTONE_FAMILIES: PantoneFamilyMeta[] = [
  { id: 'all', label: 'Semua Warna' },
  { id: 'yellow', label: 'Kuning & Emas' },
  { id: 'orange', label: 'Oranye & Coral' },
  { id: 'red', label: 'Merah & Maroon' },
  { id: 'pink', label: 'Pink & Magenta' },
  { id: 'purple', label: 'Ungu & Violet' },
  { id: 'blue', label: 'Biru & Navy' },
  { id: 'teal', label: 'Cyan & Toska' },
  { id: 'green', label: 'Hijau & Olive' },
  { id: 'earth', label: 'Cokelat & Skin' },
  { id: 'neutral', label: 'Abu-abu & Hitam' },
  { id: 'dtf_test', label: 'CMYK Pekat & Stabilo' },
];

export interface PantoneChartPresetSpec {
  id: PantoneChartPresetId;
  label: string;
  description: string;
  widthCm: number;
  maxCols: number;
  popularOnly: boolean;
  dtfTestOnly?: boolean;
  includeDtfTest?: boolean;
}

export const PANTONE_CHART_PRESETS: Record<PantoneChartPresetId, PantoneChartPresetSpec> = {
  pekat_stabilo_45: {
    id: 'pekat_stabilo_45',
    label: 'Uji CMYK Pekat & Stabilo Nyala (Lebar 45 cm · Panjang Pas)',
    description:
      'Paket khusus 24 warna Hitam Pekat (K100 vs Rich Black), CMYK Pekat, dan Stabilo Nyala lebar maksimal 45 cm.',
    widthCm: 45,
    maxCols: 8,
    popularOnly: false,
    dtfTestOnly: true,
  },
  roll_45_full: {
    id: 'roll_45_full',
    label: 'Lengkap 398 Warna + Pekat & Stabilo (Lebar 45 cm)',
    description:
      'Gabungan 374 Pantone® Solid Coated + 24 CMYK Pekat & Stabilo lebar 45 cm (panjang < 100 cm pas 1 panel).',
    widthCm: 45,
    maxCols: 16,
    popularOnly: false,
    includeDtfTest: true,
  },
  compact_a4: {
    id: 'compact_a4',
    label: 'Ringkas A4 (20 cm · 118 Warna Populer)',
    description: 'Cepat & hemat tinta — mencakup 118 warna garment best-seller.',
    widthCm: 20,
    maxCols: 9,
    popularOnly: true,
  },
  standard_a3: {
    id: 'standard_a3',
    label: 'Lengkap Standar (29 cm · 374 Warna Solid Coated)',
    description: 'Semua 374 gradasi lengkap (terang hingga gelap) beserta CMYK, Hex & RGB.',
    widthCm: 29,
    maxCols: 13,
    popularOnly: false,
  },
  jumbo_roll: {
    id: 'jumbo_roll',
    label: 'Roll DTF 53 cm · 1 Panel (374 Warna Lengkap)',
    description: 'Pas masuk 1 panel 57×100 cm dengan kotak besar & keterangan CMYK super jelas.',
    widthCm: 53,
    maxCols: 18,
    popularOnly: false,
  },
};

export const DTF_PEKAT_STABILO_SWATCHES: PantoneSwatch[] = [
  // 4 Black Recipes
  { code: 'Hitam Pure K100', family: 'dtf_test', hex: '#141414', cmykOverride: 'C0 M0 Y0 K100' },
  { code: 'Hitam Pekat DTF', family: 'dtf_test', hex: '#080808', cmykOverride: 'C45 M35 Y35 K100' },
  { code: 'Cool Jet Black', family: 'dtf_test', hex: '#030508', cmykOverride: 'C60 M40 Y40 K100' },
  { code: 'Ekstra Pekat DTF', family: 'dtf_test', hex: '#000000', cmykOverride: 'C55 M45 Y45 K100' },

  // 12 CMYK Pekat Colors
  { code: 'Cyan Pekat', family: 'dtf_test', hex: '#00AEEF', cmykOverride: 'C100 M0 Y0 K0' },
  { code: 'Magenta Pekat', family: 'dtf_test', hex: '#EC008C', cmykOverride: 'C0 M100 Y0 K0' },
  { code: 'Kuning Pekat', family: 'dtf_test', hex: '#FFF200', cmykOverride: 'C0 M0 Y100 K0' },
  { code: 'Kuning Emas Pekat', family: 'dtf_test', hex: '#FFCC00', cmykOverride: 'C0 M15 Y100 K0' },
  { code: 'Merah Cabai Pekat', family: 'dtf_test', hex: '#E30613', cmykOverride: 'C0 M100 Y100 K0' },
  { code: 'Merah Crimson Pekat', family: 'dtf_test', hex: '#C8000D', cmykOverride: 'C0 M100 Y100 K15' },
  { code: 'Merah Maroon Pekat', family: 'dtf_test', hex: '#7A0C1E', cmykOverride: 'C15 M100 Y90 K45' },
  { code: 'Biru Royal Anti-Ungu', family: 'dtf_test', hex: '#0044CC', cmykOverride: 'C100 M65 Y0 K0' },
  { code: 'Biru Dongker Navy', family: 'dtf_test', hex: '#0B1B4A', cmykOverride: 'C100 M80 Y15 K45' },
  { code: 'Hijau Emerald Pekat', family: 'dtf_test', hex: '#008A3C', cmykOverride: 'C100 M0 Y100 K15' },
  { code: 'Oranye Pekat', family: 'dtf_test', hex: '#FF5500', cmykOverride: 'C0 M72 Y100 K0' },
  { code: 'Ungu Tua Pekat', family: 'dtf_test', hex: '#4B0082', cmykOverride: 'C80 M100 Y0 K20' },

  // 8 Stabilo / Neon-Look High-Brightness Colors
  { code: 'Kuning Stabilo', family: 'dtf_test', hex: '#EEFF00', cmykOverride: 'C5 M0 Y100 K0' },
  { code: 'Lemon Stabilo', family: 'dtf_test', hex: '#F4FF00', cmykOverride: 'C3 M0 Y100 K0' },
  { code: 'Hijau Stabilo Lime', family: 'dtf_test', hex: '#66FF00', cmykOverride: 'C50 M0 Y100 K0' },
  { code: 'Hijau Neon Pop', family: 'dtf_test', hex: '#39FF14', cmykOverride: 'C40 M0 Y100 K0' },
  { code: 'Pink Stabilo', family: 'dtf_test', hex: '#FF0099', cmykOverride: 'C0 M95 Y5 K0' },
  { code: 'Oranye Stabilo', family: 'dtf_test', hex: '#FF5E00', cmykOverride: 'C0 M58 Y100 K0' },
  { code: 'Biru Stabilo Cyan', family: 'dtf_test', hex: '#00F0FF', cmykOverride: 'C85 M0 Y5 K0' },
  { code: 'Ungu Stabilo Neon', family: 'dtf_test', hex: '#B026FF', cmykOverride: 'C55 M85 Y0 K0' },
];

export const PANTONE_SOLID_COATED_SWATCHES: PantoneSwatch[] = [
  // Yellows & Golds (36)
  { code: 'Yellow C', family: 'yellow', hex: '#FEDD00', popular: true },
  { code: 'Yellow 012 C', family: 'yellow', hex: '#FFD700', popular: true },
  { code: '100 C', family: 'yellow', hex: '#F6EB61' },
  { code: '101 C', family: 'yellow', hex: '#F7EA48' },
  { code: '102 C', family: 'yellow', hex: '#FCE300', popular: true },
  { code: '103 C', family: 'yellow', hex: '#C5A900' },
  { code: '104 C', family: 'yellow', hex: '#AF9800' },
  { code: '106 C', family: 'yellow', hex: '#F9E547' },
  { code: '107 C', family: 'yellow', hex: '#FBE122' },
  { code: '108 C', family: 'yellow', hex: '#FEDB00', popular: true },
  { code: '109 C', family: 'yellow', hex: '#FFD100', popular: true },
  { code: '110 C', family: 'yellow', hex: '#DAAA00' },
  { code: '113 C', family: 'yellow', hex: '#F9E264' },
  { code: '114 C', family: 'yellow', hex: '#FBDD40' },
  { code: '115 C', family: 'yellow', hex: '#FDDA24' },
  { code: '116 C', family: 'yellow', hex: '#FFCD00', popular: true },
  { code: '117 C', family: 'yellow', hex: '#C99700' },
  { code: '118 C', family: 'yellow', hex: '#AC8400' },
  { code: '120 C', family: 'yellow', hex: '#FBDB65' },
  { code: '121 C', family: 'yellow', hex: '#FAD550' },
  { code: '122 C', family: 'yellow', hex: '#FED141' },
  { code: '123 C', family: 'yellow', hex: '#FFC72C', popular: true },
  { code: '1235 C', family: 'yellow', hex: '#FFB81C', popular: true },
  { code: '124 C', family: 'yellow', hex: '#EAAA00' },
  { code: '1245 C', family: 'yellow', hex: '#C69214' },
  { code: '125 C', family: 'yellow', hex: '#B58500' },
  { code: '129 C', family: 'yellow', hex: '#F3D03E' },
  { code: '130 C', family: 'yellow', hex: '#F2A900', popular: true },
  { code: '131 C', family: 'yellow', hex: '#CC8A00' },
  { code: '7401 C', family: 'yellow', hex: '#F3E7C6' },
  { code: '7403 C', family: 'yellow', hex: '#F4DF8F' },
  { code: '7404 C', family: 'yellow', hex: '#F5E1A4' },
  { code: '7406 C', family: 'yellow', hex: '#F1C400', popular: true },
  { code: '7408 C', family: 'yellow', hex: '#F6BE00' },
  { code: '7548 C', family: 'yellow', hex: '#FFC600', popular: true },
  { code: '7549 C', family: 'yellow', hex: '#FFB500' },

  // Oranges, Peach & Corals (34)
  { code: 'Orange 021 C', family: 'orange', hex: '#FE5000', popular: true },
  { code: 'Bright Orange C', family: 'orange', hex: '#FF5800', popular: true },
  { code: '804 C', family: 'orange', hex: '#FFAA4D' },
  { code: '805 C', family: 'orange', hex: '#FF7276' },
  { code: '811 C', family: 'orange', hex: '#FF7D59' },
  { code: '134 C', family: 'orange', hex: '#FFD97A' },
  { code: '135 C', family: 'orange', hex: '#FFC845' },
  { code: '136 C', family: 'orange', hex: '#FFBF3F' },
  { code: '137 C', family: 'orange', hex: '#FFA300', popular: true },
  { code: '1375 C', family: 'orange', hex: '#FF9E1B', popular: true },
  { code: '138 C', family: 'orange', hex: '#DE7C00' },
  { code: '141 C', family: 'orange', hex: '#F3CF7A' },
  { code: '142 C', family: 'orange', hex: '#F1BE48' },
  { code: '143 C', family: 'orange', hex: '#F1B434' },
  { code: '144 C', family: 'orange', hex: '#ED8B00', popular: true },
  { code: '145 C', family: 'orange', hex: '#CF7F00' },
  { code: '148 C', family: 'orange', hex: '#FFD19B' },
  { code: '1495 C', family: 'orange', hex: '#FF8F1C' },
  { code: '1505 C', family: 'orange', hex: '#FF6900', popular: true },
  { code: '151 C', family: 'orange', hex: '#FF8200', popular: true },
  { code: '152 C', family: 'orange', hex: '#E57200' },
  { code: '1525 C', family: 'orange', hex: '#B94700' },
  { code: '156 C', family: 'orange', hex: '#F0B37E' },
  { code: '157 C', family: 'orange', hex: '#EDA065' },
  { code: '158 C', family: 'orange', hex: '#E87722' },
  { code: '1585 C', family: 'orange', hex: '#FF6A13', popular: true },
  { code: '159 C', family: 'orange', hex: '#CB6015' },
  { code: '162 C', family: 'orange', hex: '#FFBE9F' },
  { code: '163 C', family: 'orange', hex: '#FF9D6E' },
  { code: '164 C', family: 'orange', hex: '#FF7F41' },
  { code: '165 C', family: 'orange', hex: '#FF671F', popular: true },
  { code: '1655 C', family: 'orange', hex: '#FC4C02' },
  { code: '166 C', family: 'orange', hex: '#E35205' },
  { code: '172 C', family: 'orange', hex: '#FA4616', popular: true },

  // Reds, Scarlet & Maroon (38)
  { code: 'Warm Red C', family: 'red', hex: '#F9423A', popular: true },
  { code: 'Red 032 C', family: 'red', hex: '#EF3340', popular: true },
  { code: 'Bright Red C', family: 'red', hex: '#F93822' },
  { code: '170 C', family: 'red', hex: '#FF8674' },
  { code: '171 C', family: 'red', hex: '#FF6B53' },
  { code: '173 C', family: 'red', hex: '#CF4520' },
  { code: '174 C', family: 'red', hex: '#94351A' },
  { code: '178 C', family: 'red', hex: '#FF585D', popular: true },
  { code: '1785 C', family: 'red', hex: '#F65275' },
  { code: '1787 C', family: 'red', hex: '#F4364C' },
  { code: '1788 C', family: 'red', hex: '#EE2737', popular: true },
  { code: '179 C', family: 'red', hex: '#E03C31' },
  { code: '1795 C', family: 'red', hex: '#D22630', popular: true },
  { code: '1797 C', family: 'red', hex: '#CB333B' },
  { code: '180 C', family: 'red', hex: '#BE3A34' },
  { code: '1805 C', family: 'red', hex: '#AF272F' },
  { code: '1807 C', family: 'red', hex: '#9B2732' },
  { code: '1815 C', family: 'red', hex: '#782F40' },
  { code: '185 C', family: 'red', hex: '#E4002B', popular: true },
  { code: '186 C', family: 'red', hex: '#C8102E', popular: true },
  { code: '187 C', family: 'red', hex: '#A6192E', popular: true },
  { code: '188 C', family: 'red', hex: '#76232F', popular: true },
  { code: '193 C', family: 'red', hex: '#BF0D3E' },
  { code: '194 C', family: 'red', hex: '#9B1D3B' },
  { code: '195 C', family: 'red', hex: '#782B3B' },
  { code: '199 C', family: 'red', hex: '#D50032', popular: true },
  { code: '200 C', family: 'red', hex: '#BA0C2F', popular: true },
  { code: '201 C', family: 'red', hex: '#9D2235' },
  { code: '202 C', family: 'red', hex: '#862633', popular: true },
  { code: '484 C', family: 'red', hex: '#9A3324' },
  { code: '485 C', family: 'red', hex: '#DA291C', popular: true },
  { code: '7416 C', family: 'red', hex: '#EA5D43' },
  { code: '7417 C', family: 'red', hex: '#E04E39' },
  { code: '7421 C', family: 'red', hex: '#641F2B' },
  { code: '7427 C', family: 'red', hex: '#9E1B32' },
  { code: '7620 C', family: 'red', hex: '#C63527' },
  { code: '7621 C', family: 'red', hex: '#B7312C' },
  { code: '7623 C', family: 'red', hex: '#7A232E' },

  // Pinks, Rose & Magentas (34)
  { code: 'Rubine Red C', family: 'pink', hex: '#CE0058', popular: true },
  { code: 'Rhodamine Red C', family: 'pink', hex: '#E10098', popular: true },
  { code: 'Pink C', family: 'pink', hex: '#D62598' },
  { code: '806 C', family: 'pink', hex: '#FF3EB5', popular: true },
  { code: '182 C', family: 'pink', hex: '#F9B2BD' },
  { code: '183 C', family: 'pink', hex: '#F696A8' },
  { code: '184 C', family: 'pink', hex: '#F05A7E' },
  { code: '189 C', family: 'pink', hex: '#F49AC1' },
  { code: '1895 C', family: 'pink', hex: '#F5B6CD', popular: true },
  { code: '190 C', family: 'pink', hex: '#F38B9B' },
  { code: '1905 C', family: 'pink', hex: '#EE8BB1' },
  { code: '191 C', family: 'pink', hex: '#EF6079' },
  { code: '1915 C', family: 'pink', hex: '#EA3E70' },
  { code: '192 C', family: 'pink', hex: '#E40046', popular: true },
  { code: '196 C', family: 'pink', hex: '#E9C4CD' },
  { code: '197 C', family: 'pink', hex: '#E892A3' },
  { code: '198 C', family: 'pink', hex: '#DF4661' },
  { code: '203 C', family: 'pink', hex: '#F2A2BB' },
  { code: '204 C', family: 'pink', hex: '#E67FA3' },
  { code: '205 C', family: 'pink', hex: '#E0457B', popular: true },
  { code: '206 C', family: 'pink', hex: '#CE0037' },
  { code: '210 C', family: 'pink', hex: '#F99FC9' },
  { code: '211 C', family: 'pink', hex: '#F57EB6' },
  { code: '212 C', family: 'pink', hex: '#F04E98', popular: true },
  { code: '213 C', family: 'pink', hex: '#E31C79', popular: true },
  { code: '214 C', family: 'pink', hex: '#D6006D' },
  { code: '215 C', family: 'pink', hex: '#AD1457' },
  { code: '217 C', family: 'pink', hex: '#F4C3D7' },
  { code: '218 C', family: 'pink', hex: '#EF6DB7' },
  { code: '219 C', family: 'pink', hex: '#DA1884', popular: true },
  { code: '225 C', family: 'pink', hex: '#DF1995' },
  { code: '226 C', family: 'pink', hex: '#D0006F', popular: true },
  { code: '232 C', family: 'pink', hex: '#E5408D' },
  { code: '239 C', family: 'pink', hex: '#DB3EB1' },

  // Purples, Lavender & Violets (36)
  { code: 'Purple C', family: 'purple', hex: '#BB29BB', popular: true },
  { code: 'Violet C', family: 'purple', hex: '#440099', popular: true },
  { code: 'Medium Purple C', family: 'purple', hex: '#4E008E' },
  { code: '240 C', family: 'purple', hex: '#C724B1' },
  { code: '241 C', family: 'purple', hex: '#AD1AAC' },
  { code: '242 C', family: 'purple', hex: '#7A1C79' },
  { code: '246 C', family: 'purple', hex: '#B7299C' },
  { code: '250 C', family: 'purple', hex: '#E6BCE3' },
  { code: '251 C', family: 'purple', hex: '#DF99DC' },
  { code: '252 C', family: 'purple', hex: '#C964CF' },
  { code: '253 C', family: 'purple', hex: '#AC145A' },
  { code: '254 C', family: 'purple', hex: '#90138E' },
  { code: '2562 C', family: 'purple', hex: '#D7A9E3', popular: true },
  { code: '2567 C', family: 'purple', hex: '#B998D3' },
  { code: '2572 C', family: 'purple', hex: '#C892D6' },
  { code: '2573 C', family: 'purple', hex: '#B884CB' },
  { code: '2577 C', family: 'purple', hex: '#9B72C4' },
  { code: '2582 C', family: 'purple', hex: '#9B4F96' },
  { code: '2587 C', family: 'purple', hex: '#8246AF', popular: true },
  { code: '259 C', family: 'purple', hex: '#6F263D' },
  { code: '2592 C', family: 'purple', hex: '#9B26B6', popular: true },
  { code: '2597 C', family: 'purple', hex: '#5C068C', popular: true },
  { code: '2602 C', family: 'purple', hex: '#87189D' },
  { code: '2607 C', family: 'purple', hex: '#500778' },
  { code: '2612 C', family: 'purple', hex: '#6D2077' },
  { code: '2617 C', family: 'purple', hex: '#4B1E6D' },
  { code: '264 C', family: 'purple', hex: '#C6B3DE' },
  { code: '265 C', family: 'purple', hex: '#9B75C7' },
  { code: '266 C', family: 'purple', hex: '#753BBD', popular: true },
  { code: '267 C', family: 'purple', hex: '#5F259F', popular: true },
  { code: '268 C', family: 'purple', hex: '#582C83' },
  { code: '2685 C', family: 'purple', hex: '#330072', popular: true },
  { code: '2725 C', family: 'purple', hex: '#673AB7' },
  { code: '519 C', family: 'purple', hex: '#5E2B6C' },
  { code: '527 C', family: 'purple', hex: '#6D2C91' },
  { code: '7444 C', family: 'purple', hex: '#C4B3DF' },

  // Blues, Royal & Navy (46)
  { code: 'Process Blue C', family: 'blue', hex: '#0085CA', popular: true },
  { code: 'Reflex Blue C', family: 'blue', hex: '#001489', popular: true },
  { code: 'Blue 072 C', family: 'blue', hex: '#10069F', popular: true },
  { code: '2706 C', family: 'blue', hex: '#D0DEF0' },
  { code: '2708 C', family: 'blue', hex: '#B9CBEB' },
  { code: '2716 C', family: 'blue', hex: '#9FB3E6' },
  { code: '2718 C', family: 'blue', hex: '#6E8EE0' },
  { code: '2726 C', family: 'blue', hex: '#5262CC' },
  { code: '2728 C', family: 'blue', hex: '#0047BB', popular: true },
  { code: '2736 C', family: 'blue', hex: '#1E22AA' },
  { code: '2746 C', family: 'blue', hex: '#1B1978' },
  { code: '2756 C', family: 'blue', hex: '#1E1D65' },
  { code: '2766 C', family: 'blue', hex: '#141B4D' },
  { code: '277 C', family: 'blue', hex: '#B4D0ED' },
  { code: '278 C', family: 'blue', hex: '#8AB7E9' },
  { code: '279 C', family: 'blue', hex: '#418FDE', popular: true },
  { code: '280 C', family: 'blue', hex: '#012169' },
  { code: '281 C', family: 'blue', hex: '#00205B', popular: true },
  { code: '282 C', family: 'blue', hex: '#041E42', popular: true },
  { code: '283 C', family: 'blue', hex: '#92C1E9' },
  { code: '284 C', family: 'blue', hex: '#6CACE4', popular: true },
  { code: '285 C', family: 'blue', hex: '#0072CE', popular: true },
  { code: '286 C', family: 'blue', hex: '#0032A0', popular: true },
  { code: '287 C', family: 'blue', hex: '#003087', popular: true },
  { code: '288 C', family: 'blue', hex: '#002D72' },
  { code: '289 C', family: 'blue', hex: '#0C2340', popular: true },
  { code: '290 C', family: 'blue', hex: '#B9D9EB' },
  { code: '2905 C', family: 'blue', hex: '#99D6EA' },
  { code: '2915 C', family: 'blue', hex: '#5BC2E7' },
  { code: '292 C', family: 'blue', hex: '#69B3E7' },
  { code: '2925 C', family: 'blue', hex: '#009CDE', popular: true },
  { code: '293 C', family: 'blue', hex: '#003DA5', popular: true },
  { code: '2935 C', family: 'blue', hex: '#0057B8' },
  { code: '294 C', family: 'blue', hex: '#002F6C' },
  { code: '2945 C', family: 'blue', hex: '#004C97' },
  { code: '295 C', family: 'blue', hex: '#002855' },
  { code: '2955 C', family: 'blue', hex: '#003865' },
  { code: '297 C', family: 'blue', hex: '#71C5E8' },
  { code: '298 C', family: 'blue', hex: '#41B6E6', popular: true },
  { code: '299 C', family: 'blue', hex: '#00A3E0', popular: true },
  { code: '300 C', family: 'blue', hex: '#005EB8', popular: true },
  { code: '3005 C', family: 'blue', hex: '#0077C8' },
  { code: '301 C', family: 'blue', hex: '#004B87' },
  { code: '539 C', family: 'blue', hex: '#002B49' },
  { code: '540 C', family: 'blue', hex: '#003057' },
  { code: '654 C', family: 'blue', hex: '#003B70' },

  // Cyans, Aqua & Teals (34)
  { code: 'Process Cyan C', family: 'teal', hex: '#0099DC', popular: true },
  { code: '801 C', family: 'teal', hex: '#009ACE', popular: true },
  { code: '304 C', family: 'teal', hex: '#A4DBE8' },
  { code: '305 C', family: 'teal', hex: '#59CBE8' },
  { code: '306 C', family: 'teal', hex: '#00B5E2', popular: true },
  { code: '307 C', family: 'teal', hex: '#006BA6' },
  { code: '308 C', family: 'teal', hex: '#005776' },
  { code: '310 C', family: 'teal', hex: '#72D5E8' },
  { code: '311 C', family: 'teal', hex: '#05C3DE', popular: true },
  { code: '3115 C', family: 'teal', hex: '#3BD4AE' },
  { code: '312 C', family: 'teal', hex: '#00A9CE' },
  { code: '3125 C', family: 'teal', hex: '#00AEC7', popular: true },
  { code: '313 C', family: 'teal', hex: '#0093B2' },
  { code: '3135 C', family: 'teal', hex: '#009CA6' },
  { code: '314 C', family: 'teal', hex: '#007FA3' },
  { code: '3145 C', family: 'teal', hex: '#00778B' },
  { code: '315 C', family: 'teal', hex: '#006271' },
  { code: '316 C', family: 'teal', hex: '#004851', popular: true },
  { code: '317 C', family: 'teal', hex: '#B4E6E8' },
  { code: '318 C', family: 'teal', hex: '#88DBDF' },
  { code: '319 C', family: 'teal', hex: '#2DCCD3', popular: true },
  { code: '320 C', family: 'teal', hex: '#009CA6' },
  { code: '321 C', family: 'teal', hex: '#008C95', popular: true },
  { code: '322 C', family: 'teal', hex: '#007377' },
  { code: '323 C', family: 'teal', hex: '#00595F' },
  { code: '324 C', family: 'teal', hex: '#A7E2DF' },
  { code: '3242 C', family: 'teal', hex: '#71DBD4' },
  { code: '325 C', family: 'teal', hex: '#64CCC9', popular: true },
  { code: '3252 C', family: 'teal', hex: '#2CD5C4' },
  { code: '326 C', family: 'teal', hex: '#00B2A9', popular: true },
  { code: '3262 C', family: 'teal', hex: '#00BFB3' },
  { code: '327 C', family: 'teal', hex: '#00857C', popular: true },
  { code: '328 C', family: 'teal', hex: '#007367' },
  { code: '329 C', family: 'teal', hex: '#005A50' },

  // Greens, Mint, Lime & Olives (44)
  { code: 'Green C', family: 'green', hex: '#00AB84', popular: true },
  { code: '802 C', family: 'green', hex: '#44D62C', popular: true },
  { code: '331 C', family: 'green', hex: '#B5ECE3' },
  { code: '332 C', family: 'green', hex: '#8CE2D0' },
  { code: '333 C', family: 'green', hex: '#3CDBC0', popular: true },
  { code: '334 C', family: 'green', hex: '#009F75' },
  { code: '335 C', family: 'green', hex: '#007B5F' },
  { code: '337 C', family: 'green', hex: '#9DE0CB' },
  { code: '338 C', family: 'green', hex: '#6FD1B4' },
  { code: '339 C', family: 'green', hex: '#00B388' },
  { code: '340 C', family: 'green', hex: '#00965E', popular: true },
  { code: '341 C', family: 'green', hex: '#007A53' },
  { code: '342 C', family: 'green', hex: '#006747' },
  { code: '343 C', family: 'green', hex: '#154734', popular: true },
  { code: '346 C', family: 'green', hex: '#77D48C' },
  { code: '347 C', family: 'green', hex: '#009A44', popular: true },
  { code: '348 C', family: 'green', hex: '#00843D', popular: true },
  { code: '349 C', family: 'green', hex: '#046A38' },
  { code: '350 C', family: 'green', hex: '#2C5234' },
  { code: '353 C', family: 'green', hex: '#8EDD65' },
  { code: '354 C', family: 'green', hex: '#00B140', popular: true },
  { code: '355 C', family: 'green', hex: '#009639' },
  { code: '356 C', family: 'green', hex: '#007A33' },
  { code: '357 C', family: 'green', hex: '#215732' },
  { code: '358 C', family: 'green', hex: '#A4DE7B' },
  { code: '359 C', family: 'green', hex: '#88DB5A' },
  { code: '360 C', family: 'green', hex: '#6CC24A', popular: true },
  { code: '361 C', family: 'green', hex: '#43B02A', popular: true },
  { code: '362 C', family: 'green', hex: '#509E2F' },
  { code: '363 C', family: 'green', hex: '#4A7729' },
  { code: '364 C', family: 'green', hex: '#4A773C' },
  { code: '366 C', family: 'green', hex: '#C6E38E' },
  { code: '367 C', family: 'green', hex: '#A4D65E' },
  { code: '368 C', family: 'green', hex: '#78BE20', popular: true },
  { code: '369 C', family: 'green', hex: '#64A70B' },
  { code: '374 C', family: 'green', hex: '#CBEB6B' },
  { code: '375 C', family: 'green', hex: '#97D700', popular: true },
  { code: '376 C', family: 'green', hex: '#84BD00' },
  { code: '381 C', family: 'green', hex: '#CBE226' },
  { code: '382 C', family: 'green', hex: '#C4D600', popular: true },
  { code: '575 C', family: 'green', hex: '#587A24' },
  { code: '576 C', family: 'green', hex: '#658D1B', popular: true },
  { code: '577 C', family: 'green', hex: '#93B45A' },
  { code: '7739 C', family: 'green', hex: '#319B42' },

  // Earth, Browns, Gold Metallic & Skin Tones (34)
  { code: '871 C', family: 'earth', hex: '#84754E', popular: true },
  { code: '872 C', family: 'earth', hex: '#85714D' },
  { code: '448 C', family: 'earth', hex: '#4A412A' },
  { code: '449 C', family: 'earth', hex: '#524931' },
  { code: '450 C', family: 'earth', hex: '#625636' },
  { code: '451 C', family: 'earth', hex: '#928561' },
  { code: '452 C', family: 'earth', hex: '#B0A482' },
  { code: '453 C', family: 'earth', hex: '#C9BFA4' },
  { code: '4625 C', family: 'earth', hex: '#4F2C1D', popular: true },
  { code: '463 C', family: 'earth', hex: '#6E4C1E' },
  { code: '4635 C', family: 'earth', hex: '#8E5B37' },
  { code: '464 C', family: 'earth', hex: '#8A532F' },
  { code: '465 C', family: 'earth', hex: '#B38E5D', popular: true },
  { code: '466 C', family: 'earth', hex: '#C6AA76' },
  { code: '467 C', family: 'earth', hex: '#D3BC8D' },
  { code: '468 C', family: 'earth', hex: '#DDD0B2', popular: true },
  { code: '469 C', family: 'earth', hex: '#693F23', popular: true },
  { code: '470 C', family: 'earth', hex: '#9A4D24' },
  { code: '471 C', family: 'earth', hex: '#C05131', popular: true },
  { code: '472 C', family: 'earth', hex: '#DD8265' },
  { code: '473 C', family: 'earth', hex: '#E6A891' },
  { code: '474 C', family: 'earth', hex: '#EDC7B6' },
  { code: '476 C', family: 'earth', hex: '#4E3629', popular: true },
  { code: '478 C', family: 'earth', hex: '#714331' },
  { code: '726 C', family: 'earth', hex: '#EAD9C9' },
  { code: '728 C', family: 'earth', hex: '#C99E72' },
  { code: '730 C', family: 'earth', hex: '#A4713E' },
  { code: '731 C', family: 'earth', hex: '#71441D' },
  { code: '7500 C', family: 'earth', hex: '#E8DAB8' },
  { code: '7501 C', family: 'earth', hex: '#E1CDAA', popular: true },
  { code: '7502 C', family: 'earth', hex: '#CEB888' },
  { code: '7503 C', family: 'earth', hex: '#AA9670' },
  { code: '7504 C', family: 'earth', hex: '#927B58' },
  { code: '7505 C', family: 'earth', hex: '#735B3A' },

  // Cool/Warm Grays, Silvers & Blacks (38)
  { code: 'Cool Gray 1 C', family: 'neutral', hex: '#D9D9D6', popular: true },
  { code: 'Cool Gray 2 C', family: 'neutral', hex: '#D0D0CE' },
  { code: 'Cool Gray 3 C', family: 'neutral', hex: '#C8C9C7', popular: true },
  { code: 'Cool Gray 4 C', family: 'neutral', hex: '#BBBCBC' },
  { code: 'Cool Gray 5 C', family: 'neutral', hex: '#B1B3B3', popular: true },
  { code: 'Cool Gray 6 C', family: 'neutral', hex: '#A7A8AA' },
  { code: 'Cool Gray 7 C', family: 'neutral', hex: '#97999B', popular: true },
  { code: 'Cool Gray 8 C', family: 'neutral', hex: '#888B8D' },
  { code: 'Cool Gray 9 C', family: 'neutral', hex: '#75787B', popular: true },
  { code: 'Cool Gray 10 C', family: 'neutral', hex: '#63666A' },
  { code: 'Cool Gray 11 C', family: 'neutral', hex: '#53565A', popular: true },
  { code: 'Warm Gray 1 C', family: 'neutral', hex: '#D7D2CB', popular: true },
  { code: 'Warm Gray 2 C', family: 'neutral', hex: '#CBC4BC' },
  { code: 'Warm Gray 3 C', family: 'neutral', hex: '#BFB8AF' },
  { code: 'Warm Gray 4 C', family: 'neutral', hex: '#B6ADA5' },
  { code: 'Warm Gray 5 C', family: 'neutral', hex: '#ACA39A', popular: true },
  { code: 'Warm Gray 6 C', family: 'neutral', hex: '#A59C94' },
  { code: 'Warm Gray 7 C', family: 'neutral', hex: '#968C83' },
  { code: 'Warm Gray 8 C', family: 'neutral', hex: '#8C8279' },
  { code: 'Warm Gray 9 C', family: 'neutral', hex: '#83786F' },
  { code: 'Warm Gray 10 C', family: 'neutral', hex: '#796E65' },
  { code: 'Warm Gray 11 C', family: 'neutral', hex: '#6E6259', popular: true },
  { code: '877 C', family: 'neutral', hex: '#8A8D8F', popular: true },
  { code: '7527 C', family: 'neutral', hex: '#D6D2C4', popular: true },
  { code: '7528 C', family: 'neutral', hex: '#C4BCB0' },
  { code: '427 C', family: 'neutral', hex: '#D0D3D4' },
  { code: '428 C', family: 'neutral', hex: '#C1C6C8' },
  { code: '429 C', family: 'neutral', hex: '#A2AAAD' },
  { code: '430 C', family: 'neutral', hex: '#7C878E' },
  { code: '431 C', family: 'neutral', hex: '#5B6770', popular: true },
  { code: '432 C', family: 'neutral', hex: '#333F48', popular: true },
  { code: '433 C', family: 'neutral', hex: '#1D252D' },
  { code: 'Black 2 C', family: 'neutral', hex: '#332F21' },
  { code: 'Black 3 C', family: 'neutral', hex: '#212721' },
  { code: 'Black 4 C', family: 'neutral', hex: '#31261D' },
  { code: 'Black 6 C', family: 'neutral', hex: '#101820', popular: true },
  { code: 'Black 7 C', family: 'neutral', hex: '#3D3935' },
  { code: 'Black C', family: 'neutral', hex: '#2D2926', popular: true },
];

export function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, '').trim();
  const num = parseInt(clean, 16);
  if (Number.isNaN(num) || clean.length !== 6) {
    return [0, 0, 0];
  }
  return [(num >> 16) & 0xff, (num >> 8) & 0xff, num & 0xff];
}

export function rgbToCmykPercent([r, g, b]: [number, number, number]): [
  number,
  number,
  number,
  number,
] {
  const rf = Math.max(0, Math.min(255, r)) / 255;
  const gf = Math.max(0, Math.min(255, g)) / 255;
  const bf = Math.max(0, Math.min(255, b)) / 255;
  const k = 1 - Math.max(rf, gf, bf);
  if (k >= 0.999) {
    return [0, 0, 0, 100];
  }
  const inv = 1 - k;
  const c = Math.round(((1 - rf - k) / inv) * 100);
  const m = Math.round(((1 - gf - k) / inv) * 100);
  const y = Math.round(((1 - bf - k) / inv) * 100);
  return [
    Math.max(0, Math.min(100, c)),
    Math.max(0, Math.min(100, m)),
    Math.max(0, Math.min(100, y)),
    Math.max(0, Math.min(100, Math.round(k * 100))),
  ];
}

export function formatCmykLabel(hex: string, cmykOverride?: string): string {
  if (cmykOverride) return cmykOverride;
  const [c, m, y, k] = rgbToCmykPercent(hexToRgbTuple(hex));
  return `C${c} M${m} Y${y} K${k}`;
}

export function isLightRgb([r, g, b]: [number, number, number]): boolean {
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return lum > 155;
}

export function getAllChartCatalogSwatches(includeDtfTest = true): PantoneSwatch[] {
  return includeDtfTest
    ? [...DTF_PEKAT_STABILO_SWATCHES, ...PANTONE_SOLID_COATED_SWATCHES]
    : PANTONE_SOLID_COATED_SWATCHES;
}

export function filterPantoneSwatches(params: {
  query?: string;
  family?: PantoneFamilyId;
  popularOnly?: boolean;
}): PantoneSwatch[] {
  const q = (params.query || '').trim().toLowerCase();
  const fam = params.family || 'all';
  const source =
    fam === 'dtf_test'
      ? DTF_PEKAT_STABILO_SWATCHES
      : fam === 'all'
        ? getAllChartCatalogSwatches(true)
        : PANTONE_SOLID_COATED_SWATCHES;
  return source.filter((sw) => {
    if (fam !== 'all' && sw.family !== fam) return false;
    if (params.popularOnly && !sw.popular) return false;
    if (!q) return true;
    const cmykTxt = formatCmykLabel(sw.hex, sw.cmykOverride).toLowerCase();
    return (
      sw.code.toLowerCase().includes(q) ||
      `pms ${sw.code}`.toLowerCase().includes(q) ||
      sw.hex.toLowerCase().includes(q) ||
      cmykTxt.includes(q)
    );
  });
}

export interface PantoneChartLayoutSpec {
  widthCm: number;
  heightCm: number;
  dpi: number;
  pixelWidth: number;
  pixelHeight: number;
  cols: number;
  rows: number;
  marginPx: number;
  headerPx: number;
  gapPx: number;
  cellW: number;
  cellH: number;
}

export function computePantoneChartLayout(params: {
  swatchCount: number;
  widthCm: number;
  maxCols: number;
  dpi?: number;
}): PantoneChartLayoutSpec {
  const dpi = Math.max(150, Math.min(300, params.dpi ?? 300));
  const pxPerCm = dpi / 2.54;
  const widthCm = Math.max(8, Math.min(55, params.widthCm));
  const count = Math.max(1, params.swatchCount);
  const cols = Math.max(1, Math.min(params.maxCols, count));
  const rows = Math.ceil(count / cols);

  const pixelWidth = Math.round(widthCm * pxPerCm);
  const marginPx = Math.round(0.42 * pxPerCm);
  const headerPx = Math.round(1.38 * pxPerCm);
  const gapPx = Math.max(6, Math.round(0.12 * pxPerCm));

  const gridWidthPx = pixelWidth - marginPx * 2;
  const cellW = Math.max(40, Math.floor((gridWidthPx - gapPx * (cols - 1)) / cols));
  // Taller card proportion (1 : 1.38) gives crisp room for Pantone Code + CMYK + Hex/RGB lines
  const cellH = Math.round(cellW * 1.38);

  const pixelHeight =
    marginPx + headerPx + rows * cellH + Math.max(0, rows - 1) * gapPx + marginPx;
  const heightCm = Number((pixelHeight / pxPerCm).toFixed(2));

  return {
    widthCm: Number(widthCm.toFixed(2)),
    heightCm,
    dpi,
    pixelWidth,
    pixelHeight,
    cols,
    rows,
    marginPx,
    headerPx,
    gapPx,
    cellW,
    cellH,
  };
}

export interface RenderPantoneChartParams {
  swatches: PantoneSwatch[];
  widthCm: number;
  maxCols: number;
  dpi?: number;
  backgroundStyle: PantoneBackgroundStyle;
  titleSuffix?: string;
}

export function renderPantoneChartToCanvas(params: RenderPantoneChartParams): {
  canvas: HTMLCanvasElement;
  layout: PantoneChartLayoutSpec;
} {
  const swatches =
    params.swatches.length > 0 ? params.swatches : PANTONE_SOLID_COATED_SWATCHES.slice(0, 24);
  const layout = computePantoneChartLayout({
    swatchCount: swatches.length,
    widthCm: params.widthCm,
    maxCols: params.maxCols,
    dpi: params.dpi ?? 300,
  });

  const canvas = document.createElement('canvas');
  canvas.width = layout.pixelWidth;
  canvas.height = layout.pixelHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { canvas, layout };
  }

  const { marginPx, headerPx, gapPx, cellW, cellH, cols } = layout;

  if (params.backgroundStyle === 'white_sheet') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, layout.pixelWidth, layout.pixelHeight);
  } else {
    ctx.clearRect(0, 0, layout.pixelWidth, layout.pixelHeight);
  }

  const titleFontSize = Math.max(22, Math.round(headerPx * 0.34));
  const subFontSize = Math.max(13, Math.round(headerPx * 0.17));
  if (params.backgroundStyle === 'card_badges') {
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.roundRect(marginPx, marginPx, layout.pixelWidth - marginPx * 2, headerPx - gapPx, 10);
    ctx.fill();
  }

  const headerTextX =
    params.backgroundStyle === 'card_badges' ? marginPx + Math.round(gapPx * 1.2) : marginPx;

  if (params.backgroundStyle === 'swatches_only') {
    ctx.lineWidth = Math.max(3, Math.round(titleFontSize * 0.18));
    ctx.strokeStyle = '#0F172A';
    ctx.font = `700 ${titleFontSize}px "Inter", Arial, sans-serif`;
    ctx.textBaseline = 'top';
    const titleStr = `PANTONE® SOLID COATED · DTF COLOR CHART (CMYK / HEX / RGB)`;
    ctx.strokeText(titleStr, headerTextX, marginPx + Math.round(headerPx * 0.12));
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(titleStr, headerTextX, marginPx + Math.round(headerPx * 0.12));

    ctx.font = `500 ${subFontSize}px "Inter", Arial, sans-serif`;
    const subStr = `${swatches.length} Warna · ${layout.widthCm} × ${layout.heightCm} cm (${layout.dpi} DPI)${params.titleSuffix ? ` · ${params.titleSuffix}` : ''}`;
    ctx.strokeText(subStr, headerTextX, marginPx + Math.round(headerPx * 0.56));
    ctx.fillText(subStr, headerTextX, marginPx + Math.round(headerPx * 0.56));
  } else {
    ctx.fillStyle = '#0F172A';
    ctx.font = `700 ${titleFontSize}px "Inter", Arial, sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(
      'PANTONE® SOLID COATED · DTF COLOR CHART (CMYK / HEX / RGB)',
      headerTextX,
      marginPx + Math.round(headerPx * 0.14)
    );

    ctx.fillStyle = '#475569';
    ctx.font = `500 ${subFontSize}px "Inter", Arial, sans-serif`;
    ctx.fillText(
      `${swatches.length} Warna · ${layout.widthCm} × ${layout.heightCm} cm (${layout.dpi} DPI)${params.titleSuffix ? ` · ${params.titleSuffix}` : ''} · Cetak dengan setting ICC & Kalibrasi produksi`,
      headerTextX,
      marginPx + Math.round(headerPx * 0.57)
    );

    if (params.backgroundStyle === 'white_sheet') {
      ctx.fillStyle = '#CBD5E1';
      ctx.fillRect(
        marginPx,
        marginPx + headerPx - Math.max(4, Math.round(gapPx * 0.6)),
        layout.pixelWidth - marginPx * 2,
        2
      );
    }
  }

  const gridTopPx = marginPx + headerPx;
  const cardPad = Math.max(4, Math.round(cellW * 0.042));
  const codeFontSize = Math.max(12, Math.round(cellW * 0.112));
  const cmykFontSize = Math.max(9, Math.round(cellW * 0.074));
  const metaFontSize = Math.max(8, Math.round(cellW * 0.068));

  for (let i = 0; i < swatches.length; i++) {
    const sw = swatches[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = marginPx + col * (cellW + gapPx);
    const y = gridTopPx + row * (cellH + gapPx);

    const rgb = hexToRgbTuple(sw.hex);
    const cmykStr = formatCmykLabel(sw.hex, sw.cmykOverride);
    const lightTint = isLightRgb(rgb);

    if (params.backgroundStyle === 'white_sheet' || params.backgroundStyle === 'card_badges') {
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = Math.max(1, Math.round(cellW * 0.008));
      ctx.beginPath();
      ctx.roundRect(x, y, cellW, cellH, Math.max(4, Math.round(cellW * 0.035)));
      ctx.fill();
      ctx.stroke();

      const swatchX = x + cardPad;
      const swatchY = y + cardPad;
      const swatchW = cellW - cardPad * 2;
      const labelAreaH = Math.round(cellH * 0.34);
      const swatchH = Math.max(20, cellH - cardPad * 2 - labelAreaH);

      ctx.fillStyle = sw.hex;
      ctx.fillRect(swatchX, swatchY, swatchW, swatchH);
      if (lightTint) {
        ctx.strokeStyle = '#E2E8F0';
        ctx.lineWidth = 1;
        ctx.strokeRect(swatchX, swatchY, swatchW, swatchH);
      }

      const line1Y = swatchY + swatchH + Math.max(4, Math.round(labelAreaH * 0.10));
      const line2Y = line1Y + Math.round(codeFontSize * 1.18);
      const line3Y = line2Y + Math.round(cmykFontSize * 1.24);

      ctx.fillStyle = '#0F172A';
      ctx.font = `700 ${codeFontSize}px "Inter", Arial, sans-serif`;
      ctx.textBaseline = 'top';
      ctx.fillText(sw.code, swatchX, line1Y, swatchW);

      ctx.fillStyle = '#1E293B';
      ctx.font = `600 ${cmykFontSize}px "JetBrains Mono", monospace`;
      ctx.fillText(cmykStr, swatchX, line2Y, swatchW);

      ctx.fillStyle = '#64748B';
      ctx.font = `500 ${metaFontSize}px "JetBrains Mono", monospace`;
      ctx.fillText(`${sw.hex} · ${rgb[0]},${rgb[1]},${rgb[2]}`, swatchX, line3Y, swatchW);
    } else {
      const labelAreaH = Math.round(cellH * 0.32);
      const swatchH = cellH - labelAreaH;
      ctx.fillStyle = sw.hex;
      ctx.fillRect(x, y, cellW, swatchH);

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(x, y + swatchH, cellW, labelAreaH);

      const textX = x + 4;
      const maxTextW = cellW - 8;
      const line1Y = y + swatchH + Math.max(3, Math.round(labelAreaH * 0.09));
      const line2Y = line1Y + Math.round(codeFontSize * 1.16);
      const line3Y = line2Y + Math.round(cmykFontSize * 1.2);

      ctx.fillStyle = '#0F172A';
      ctx.font = `700 ${codeFontSize}px "Inter", Arial, sans-serif`;
      ctx.textBaseline = 'top';
      ctx.fillText(sw.code, textX, line1Y, maxTextW);

      ctx.fillStyle = '#1E293B';
      ctx.font = `600 ${cmykFontSize}px "JetBrains Mono", monospace`;
      ctx.fillText(cmykStr, textX, line2Y, maxTextW);

      ctx.fillStyle = '#64748B';
      ctx.font = `500 ${metaFontSize}px "JetBrains Mono", monospace`;
      ctx.fillText(sw.hex, textX, line3Y, maxTextW);
    }
  }

  return { canvas, layout };
}
