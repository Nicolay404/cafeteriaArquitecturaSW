// Datos de EJEMPLO: productos, precios y alérgenos de muestra, no del negocio. Se cambian aquí y se
// cargan con `pnpm catalog:seed`. Origen y licencia de las fotos: fotos/CREDITOS.md.

export const MENU_EJEMPLO = {
  nombre: 'Carta de la casa',
  descripcion: 'Menú de ejemplo: los productos y precios son de muestra.',
  horarios: [],
};

function producto(
  foto: string,
  nombre: string,
  precioCentavos: number,
  descripcion: string,
  textoAlternativo: string,
  alergenos: string[] = [],
) {
  return { foto, nombre, precioCentavos, descripcion, textoAlternativo, alergenos };
}

export const CATEGORIAS_EJEMPLO = [
  {
    nombre: 'Café caliente',
    productos: [
      producto(
        'capuchino',
        'Capuchino',
        275,
        'Espresso, leche vaporizada y una capa generosa de espuma.',
        'Taza blanca de capuchino con arte latte en forma de hoja.',
        ['leche'],
      ),
      producto(
        'latte',
        'Latte en vaso',
        300,
        'Más leche que espresso: suave y cremoso.',
        'Vaso de café latte con dibujo en la espuma sobre una mesa de madera.',
        ['leche'],
      ),
      producto(
        'cafe-con-crema',
        'Café con crema',
        250,
        'Espresso corto coronado con crema batida.',
        'Taza blanca pequeña de café con crema batida sobre su plato.',
        ['leche'],
      ),
      producto(
        'cafe-con-helado',
        'Café con helado',
        350,
        'Café recién hecho sobre una bola de helado de vainilla.',
        'Taza oscura de café con una bola de helado sobre una mesa de madera.',
        ['leche'],
      ),
    ],
  },
  {
    nombre: 'Bebidas frías',
    productos: [
      producto(
        'cafe-helado',
        'Café helado con leche',
        325,
        'Café frío y leche servidos con hielo.',
        'Vaso alto de café helado mezclándose con leche.',
        ['leche'],
      ),
      producto(
        'cafe-frio',
        'Café frío',
        300,
        'Extracción en frío, sin leche, con mucho hielo.',
        'Frasco de vidrio con café negro y cubos de hielo.',
      ),
    ],
  },
  {
    nombre: 'Té y chocolate',
    productos: [
      producto(
        'infusion',
        'Infusión en tetera',
        225,
        'Hierbas en agua caliente, servidas desde la tetera.',
        'Tetera blanca sirviendo una infusión en una taza sobre su plato.',
      ),
      producto(
        'chocolate-caliente',
        'Chocolate caliente',
        300,
        'Chocolate espeso preparado con leche.',
        'Taza de chocolate caliente junto a galletas y un libro abierto.',
        ['leche'],
      ),
    ],
  },
  {
    nombre: 'Panadería y dulces',
    productos: [
      producto(
        'croissant',
        'Croissant',
        190,
        'Hojaldre de mantequilla horneado.',
        'Croissants dorados servidos en una bandeja oscura.',
        ['gluten', 'leche', 'huevos'],
      ),
      producto(
        'galletas',
        'Galletas de la casa',
        150,
        'Crujientes por fuera y suaves al centro.',
        'Galletas recién horneadas en una sartén pequeña de hierro.',
        ['gluten', 'leche', 'huevos'],
      ),
      producto(
        'galletas-almendra',
        'Galletas de almendra',
        175,
        'Cubiertas con almendra laminada.',
        'Galletas con almendra laminada sobre un plato de barro.',
        ['gluten', 'huevos', 'frutos_secos'],
      ),
      producto(
        'cheesecake',
        'Cheesecake',
        375,
        'Porción cremosa decorada con fruta.',
        'Porción de cheesecake amarillo con frutos rojos en un plato blanco.',
        ['gluten', 'leche', 'huevos'],
      ),
      producto(
        'panqueques',
        'Panqueques con fruta',
        425,
        'Torre de panqueques con fresas, arándanos y miel.',
        'Torre de panqueques con fresas y arándanos bañados en miel.',
        ['gluten', 'leche', 'huevos'],
      ),
    ],
  },
  {
    nombre: 'Salado',
    productos: [
      producto(
        'tostada-aguacate',
        'Tostada de aguacate y huevo',
        450,
        'Pan tostado con aguacate, huevo y hojas verdes.',
        'Tostada con aguacate, huevo cocido y hojas verdes en un plato oscuro.',
        ['gluten', 'huevos'],
      ),
      producto(
        'sandwich-casa',
        'Sándwich de la casa',
        475,
        'Pan rústico con embutido, queso, tomate y lechuga.',
        'Sándwich de pan rústico con embutido, tomate y lechuga.',
        ['gluten', 'leche'],
      ),
      producto(
        'sandwich-italiano',
        'Sándwich italiano',
        525,
        'Embutidos, queso y vegetales en pan crujiente.',
        'Sándwich cortado por la mitad con capas de embutido, queso y vegetales.',
        ['gluten', 'leche'],
      ),
    ],
  },
];
