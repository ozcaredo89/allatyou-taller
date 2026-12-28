type Range = readonly [min: number, max: number]

function services(pads: Range, discs: Range, fluid: Range) {
  return [
    { name: 'Cambio de pastillas delanteras', range: pads },
    { name: 'Cambio de discos y pastillas delanteras', range: discs },
    { name: 'Purga y cambio de líquido de frenos', range: fluid },
  ] as const
}

// Estimaciones en COP, según el modelo y los repuestos.
export const brandServices = {
  Chevrolet: services([130000, 290000], [360000, 680000], [80000, 150000]),
  Renault: services([140000, 300000], [380000, 700000], [80000, 150000]),
  Mazda: services([180000, 380000], [480000, 950000], [100000, 180000]),
  Kia: services([150000, 320000], [400000, 780000], [90000, 160000]),
  Toyota: services([190000, 420000], [500000, 1100000], [100000, 190000]),
  Nissan: services([170000, 360000], [450000, 900000], [90000, 170000]),
  Hyundai: services([150000, 330000], [400000, 800000], [90000, 160000]),
  Volkswagen: services([180000, 400000], [490000, 980000], [100000, 190000]),
  Ford: services([180000, 400000], [480000, 990000], [100000, 180000]),
  Subaru: services([220000, 450000], [600000, 1200000], [110000, 200000]),
  Mitsubishi: services([190000, 420000], [520000, 1100000], [100000, 190000]),
  Honda: services([190000, 400000], [490000, 1000000], [100000, 180000]),
  JAC: services([150000, 340000], [420000, 850000], [90000, 160000]),
  Dodge: services([200000, 440000], [550000, 1150000], [100000, 190000]),
  Jeep: services([220000, 450000], [600000, 1200000], [110000, 200000]),
  Suzuki: services([140000, 310000], [390000, 740000], [90000, 160000]),
}

export type Brand = keyof typeof brandServices
