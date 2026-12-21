/**
 * Textos de las PÁGINAS LEGALES de la tienda:
 *   /privacidad → privacidad(datos)
 *   /terminos   → terminos(datos)
 *
 * Para cambiar un texto, editalo acá: no hace falta tocar ningún componente.
 *
 * Los DATOS DEL COMERCIO (razón social, CUIT, dirección, email, horarios,
 * costo de envío y plazo de cambios por gusto) NO están acá: se cargan en el panel (Configuración) y
 * llegan como `C` a cada documento. Ver src/lib/store-settings.ts.
 *
 * Cómo se arma cada documento:
 *   - Cada sección tiene un `id` (es el ancla del índice: /terminos#envios),
 *     un `titulo` y una lista de `bloques`.
 *   - Un bloque es un párrafo (texto) o una lista con viñetas ({ lista: [...] }).
 *   - "[COMPLETAR]" se ve RESALTADO en amarillo en la página, para que nadie
 *     lo pase por alto. Antes de lanzar la tienda no debería quedar ninguno.
 *   - Si cambiás algo importante, actualizá también `actualizado` (AAAA-MM-DD).
 *
 * Importante: estos textos son una base razonable, no un asesoramiento legal.
 * Conviene que los revise un contador o abogado antes del lanzamiento.
 */

// ---------------------------------------------------------------------------
// Datos fijos (no se editan desde el panel)
// ---------------------------------------------------------------------------

export const NOMBRE_COMERCIO = "Home Deko";
export const SITIO = "www.homedekotrevelin.com";

/** 1 → "1 día corrido", 30 → "30 días corridos". */
function diasCorridos(dias: number) {
  return dias === 1 ? "1 día corrido" : `${dias} días corridos`;
}

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

/**
 * Datos del comercio que usan los documentos y el pie de página.
 * Los arma datosComercio() (src/lib/store-settings.ts) a partir de la
 * configuración del panel. Lo que falta cargar llega como "[COMPLETAR]".
 */
export type DatosComercio = {
  nombre: string;
  razonSocial: string;
  /** Ya con formato: 20-12345678-6 */
  cuit: string;
  direccion: string;
  sitio: string;
  email: string;
  /** Horarios del local para retirar pedidos. */
  horarios: string;
  /**
   * Días para cambios por gusto (sin falla). 0 = no se aceptan.
   * El arrepentimiento (10 días) y la garantía por falla van siempre: son ley.
   */
  cambiosDias: number;
  /** Costo del envío a domicilio, ya con formato: "$ 20.000". */
  envioDomicilio: string;
  /** Envío gratis desde ("$ 80.000"), o null si no hay. */
  envioGratisDesde: string | null;
  /** Plazo de despacho ("24 a 48 h hábiles"). Opcional: si no se cargó, llega "" y no se menciona. */
  despacho: string;
  /** Procesadores de pagos activos ("Mercado Pago", "Mercado Pago o Getnet", "Mercado Pago, Getnet o Naranja X"…). */
  procesador: string;
  /** Transferencia con su % de descuento (0 = sin descuento), o null si no se ofrece. */
  transferencia: { descuento: number } | null;
};

export type Bloque = string | { lista: string[] };

export type Seccion = {
  /** Ancla en la URL (sin espacios ni tildes). */
  id: string;
  titulo: string;
  bloques: Bloque[];
};

export type DocumentoLegal = {
  titulo: string;
  /** Una o dos frases que van debajo del título. */
  resumen: string;
  /** Fecha de "Última actualización", en formato AAAA-MM-DD. */
  actualizado: string;
  secciones: Seccion[];
};

// ---------------------------------------------------------------------------
// Política de privacidad
// ---------------------------------------------------------------------------

export function privacidad(C: DatosComercio): DocumentoLegal {
  return {
    titulo: "Política de privacidad",
    resumen: `Cómo cuidamos tus datos cuando comprás o creás una cuenta en ${C.sitio}. Lo explicamos en simple: qué datos pedimos, para qué y qué podés hacer con ellos.`,
    actualizado: "2026-12-21",
    secciones: [
      {
        id: "responsable",
        titulo: "Quiénes somos",
        bloques: [
          `${C.nombre} es una tienda de artículos para el hogar con local en ${C.direccion}. Somos los responsables de los datos personales que se cargan en ${C.sitio}.`,
          {
            lista: [
              `Razón social: ${C.razonSocial}`,
              `CUIT: ${C.cuit}`,
              `Domicilio: ${C.direccion}`,
              `Email de contacto: ${C.email}`,
            ],
          },
        ],
      },
      {
        id: "datos",
        titulo: "Qué datos recolectamos",
        bloques: [
          "Solo pedimos los datos que necesitamos para venderte y entregarte tu compra:",
          {
            lista: [
              "Datos de tu cuenta: nombre y email y, si entrás con Google, también tu foto de perfil. Si entrás con tu email, te mandamos un código de un solo uso: no te pedimos ninguna contraseña. Si querés, también tu teléfono y una dirección de envío (con piso o depto e indicaciones para la entrega), para completar tus compras más rápido.",
              "Datos de tus compras: productos, montos, fecha, estado del pedido y medio de pago usado.",
              ...(C.transferencia
                ? [
                    "Si pagás por transferencia: el comprobante que subís, el nombre del titular de la cuenta desde la que transferiste, la fecha y la hora y, si lo escribís, el número de operación.",
                  ]
                : []),
              "Datos de envío: nombre de quien recibe, dirección, localidad, provincia, código postal y teléfono.",
              "Datos de contacto: lo que nos escribas por email, WhatsApp o redes sociales.",
            ],
          },
          "Podés comprar como invitado, sin crear una cuenta. En ese caso pedimos nombre, email, teléfono y, si elegís envío, la dirección.",
        ],
      },
      {
        id: "google",
        titulo: "Inicio de sesión con Google",
        bloques: [
          `Podés crear tu cuenta en ${C.sitio} con el botón "Continuar con Google". Es opcional: también podés comprar como invitado o entrar con tu email y un código que te mandamos.`,
          "Qué datos de Google usamos. Al iniciar sesión, Google nos comparte únicamente:",
          {
            lista: [
              "Tu nombre.",
              "Tu dirección de email.",
              "Tu foto de perfil.",
            ],
          },
          "No pedimos ni recibimos tu contraseña de Google, ni acceso a tus correos de Gmail, contactos, calendario, archivos de Drive, ubicación ni a ningún otro dato o servicio de tu cuenta de Google.",
          "Para qué los usamos. Solo para:",
          {
            lista: [
              "Crear tu cuenta en la tienda e identificarte cada vez que entrás, sin que tengas que crear otra contraseña.",
              "Mostrarte tus pedidos y su seguimiento (preparando, enviado con código de seguimiento, listo para retirar, entregado).",
              "Completar tu nombre y email al comprar y mandarte los emails de tus compras (confirmación, envío y aviso de retiro).",
              "Mostrar tu nombre en el menú de tu cuenta.",
            ],
          },
          "No usamos tus datos de Google para publicidad, no los usamos para armar perfiles y no te mandamos promociones sin tu permiso.",
          "No los compartimos ni los vendemos. Nunca vendemos, alquilamos ni cedemos tus datos de Google a nadie. Solo los guarda, en nuestro nombre, el proveedor de base de datos e inicio de sesión que hace funcionar la tienda, que no puede usarlos para nada más. Además, el uso de la información recibida de las API de Google cumple con la Política de datos del usuario de los servicios de API de Google (Google API Services User Data Policy), incluidos los requisitos de uso limitado.",
          "Cuánto tiempo los guardamos. Tu nombre, email y foto de perfil se guardan mientras tengas tu cuenta. Si eliminás la cuenta, los borramos (ver \"Tu cuenta\"). Lo único que conservamos son los datos de las compras que ya hiciste (por ejemplo, el nombre y el email que figuran en un pedido), durante el plazo que exigen las leyes contables e impositivas (hasta 10 años, según el artículo 328 del Código Civil y Comercial), y solo para cumplir esas obligaciones.",
          `Cómo pedir que se borren. Lo más rápido es hacerlo vos desde Mi cuenta → "Eliminar mi cuenta": se borran en el momento. También podés escribirnos a ${C.email} desde el email de tu cuenta, con el asunto "Borrar mi cuenta", o pedirlo personalmente en el local (${C.direccion}): lo hacemos dentro de los 5 días hábiles y te confirmamos por email. Es gratis y no tenés que explicar el motivo.`,
          "Cómo quitarnos el acceso. Además, podés desconectar Home Deko de tu cuenta de Google cuando quieras en myaccount.google.com/connections. Así Google deja de compartirnos tus datos; para borrar los que ya guardamos, eliminá tu cuenta como se explica arriba.",
        ],
      },
      {
        id: "cuenta",
        titulo: "Tu cuenta",
        bloques: [
          "Tener una cuenta es opcional. Podés entrar con Google o con tu email y un código de un solo uso que te mandamos cada vez: no te pedimos ninguna contraseña.",
          "Desde Mi cuenta podés ver tus pedidos y su estado, y ver y corregir tus datos y tu dirección de envío guardada cuando quieras.",
          "Cuando entrás con un email verificado, sumamos a tu cuenta las compras que hayas hecho como invitado con ese mismo email, para que las veas todas juntas.",
          "Podés eliminar tu cuenta cuando quieras desde Mi cuenta → \"Eliminar mi cuenta\". Borramos en el momento tu nombre, tu teléfono, tu dirección guardada, tu acceso y el DNI y la dirección de facturación de tus pedidos. Los pedidos que ya hiciste los conservamos, sin vincularlos a ninguna cuenta, solo para cumplir las obligaciones contables e impositivas (hasta 10 años).",
        ],
      },
      {
        id: "uso",
        titulo: "Para qué usamos tus datos",
        bloques: [
          {
            lista: [
              "Procesar tus compras y confirmar el pago.",
              "Preparar y enviar tu pedido, o avisarte cuando está listo para retirar.",
              "Mandarte emails sobre tu compra: confirmación, envío con código de seguimiento y aviso de retiro.",
              "Responder tus consultas, cambios y devoluciones.",
              "Cumplir con nuestras obligaciones legales, contables e impositivas.",
              "Mejorar la tienda con estadísticas anónimas de visitas (ver \"Cookies y medición de visitas\").",
            ],
          },
          "No te vamos a mandar publicidad por email sin tu permiso.",
        ],
      },
      {
        id: "pagos",
        titulo: `Pagos con ${C.procesador}`,
        bloques: [
          `Los pagos se hacen a través de ${C.procesador}. Cuando pagás, cargás los datos de tu tarjeta directamente en la página segura de ${C.procesador}, no en nuestro sitio.`,
          `Nosotros no vemos ni guardamos los datos de tus tarjetas. ${C.procesador} solo nos informa si el pago fue aprobado, el monto y el medio de pago usado. El uso de tus datos por parte de ${C.procesador} se rige por su propia política de privacidad.`,
          `Para procesar el pago le pasamos a ${C.procesador} tu nombre, tu email, tu DNI y tu dirección de facturación (los pide para validar la tarjeta). El DNI y la dirección de facturación quedan guardados en el pedido y se borran si eliminás tu cuenta.`,
          ...(C.transferencia
            ? [
                "Si pagás por transferencia, la hacés desde tu banco o billetera virtual. El comprobante se guarda en un lugar privado y solo lo ve el equipo de la tienda, para encontrar tu pago en la cuenta.",
              ]
            : []),
        ],
      },
      {
        id: "compartir",
        titulo: "Con quién compartimos tus datos",
        bloques: [
          "Nunca vendemos ni alquilamos tus datos. Solo los compartimos, en la medida necesaria, con:",
          {
            lista: [
              `${C.procesador}, para procesar el pago.`,
              "La empresa de envíos que lleva tu pedido, para entregártelo (nombre, dirección y teléfono).",
              "Los proveedores tecnológicos que hacen funcionar la tienda: alojamiento del sitio, base de datos e inicio de sesión, y envío de emails. Solo pueden usar los datos para prestarnos ese servicio.",
              "Autoridades, cuando una ley o una orden judicial nos obligue.",
            ],
          },
          "Algunos de estos proveedores pueden guardar la información en servidores fuera de Argentina, con medidas de seguridad adecuadas.",
        ],
      },
      {
        id: "cookies",
        titulo: "Cookies y medición de visitas",
        bloques: [
          "Las cookies son pequeños archivos que el sitio guarda en tu navegador. Usamos:",
          {
            lista: [
              "Cookies necesarias: para mantener tu sesión iniciada y que la tienda funcione (por ejemplo, el carrito). Sin ellas el sitio no funciona bien.",
              "Medición anónima de visitas: contamos cuántas personas visitan la tienda, qué productos miran y de dónde llegan (por ejemplo, Instagram o Google). Es un contador propio, sin cookies, que no guarda tu nombre, tu email, tu dirección IP ni ningún dato que te identifique: solo suma uno al total del día.",
              "Medición de velocidad: medimos cuánto tardan en cargar las páginas para que la tienda funcione mejor. Lo hace el servicio de alojamiento del sitio (Vercel), sin cookies, con datos técnicos como la página, el tipo de dispositivo, el navegador y el país. No le enviamos tu nombre, tu email ni los datos de tu compra.",
            ],
          },
          "No usamos cookies de publicidad ni de seguimiento de terceros. Podés borrar o bloquear las cookies desde la configuración de tu navegador, pero si bloqueás las necesarias quizás no puedas iniciar sesión o comprar.",
        ],
      },
      {
        id: "conservacion",
        titulo: "Cuánto tiempo guardamos tus datos",
        bloques: [
          "Los datos de tu cuenta se guardan mientras la tengas activa. Si la eliminás desde Mi cuenta, se borran en el momento; si nos pedís que la borremos, lo hacemos dentro de los 5 días hábiles (ver \"Tu cuenta\").",
          "Los datos de las compras los conservamos el tiempo que exigen las normas contables e impositivas, aunque borres tu cuenta.",
        ],
      },
      {
        id: "seguridad",
        titulo: "Seguridad",
        bloques: [
          "Usamos conexión segura (HTTPS) y accesos restringidos: solo los administradores de Home Deko pueden ver los datos de los pedidos, y cada cliente ve únicamente los suyos. Para entrar a tu cuenta usás Google o un código de un solo uso que te llega por email: no guardamos contraseñas de clientes. Ningún sistema es 100 % infalible, pero tomamos medidas razonables para proteger tu información.",
        ],
      },
      {
        id: "derechos",
        titulo: "Tus derechos",
        bloques: [
          "Según la Ley 25.326 de Protección de los Datos Personales, podés en cualquier momento:",
          {
            lista: [
              "Acceder a tus datos: saber qué datos tuyos tenemos.",
              "Rectificarlos o actualizarlos si están mal o cambiaron.",
              "Pedir que los borremos (supresión), salvo los que la ley nos obligue a conservar.",
              "Pedir que no los usemos para algo en particular.",
            ],
          },
          "Si tenés cuenta, podés ver y corregir tus datos vos mismo desde Mi cuenta, y también eliminarla.",
          `Para cualquiera de estos pedidos, escribinos a ${C.email} desde el email de tu cuenta (o indicando el email que usaste en la compra). Te respondemos dentro de los plazos que fija la ley: 10 días corridos para el acceso y 5 días hábiles para rectificar o borrar.`,
          "El titular de los datos personales tiene la facultad de ejercer el derecho de acceso a los mismos en forma gratuita a intervalos no inferiores a seis meses, salvo que se acredite un interés legítimo al efecto conforme lo establecido en el artículo 14, inciso 3 de la Ley N° 25.326.",
          "La AGENCIA DE ACCESO A LA INFORMACIÓN PÚBLICA, en su carácter de Órgano de Control de la Ley N° 25.326, tiene la atribución de atender las denuncias y reclamos que interpongan quienes resulten afectados en sus derechos por incumplimiento de las normas vigentes en materia de protección de datos personales.",
        ],
      },
      {
        id: "menores",
        titulo: "Menores de edad",
        bloques: [
          "La tienda está pensada para personas mayores de 18 años. Si sos menor, pedile a una persona adulta que haga la compra por vos.",
        ],
      },
      {
        id: "cambios",
        titulo: "Cambios en esta política",
        bloques: [
          "Si cambiamos esta política, publicamos la versión nueva en esta página con la fecha de \"Última actualización\". Si el cambio es importante, también lo avisamos en la tienda.",
        ],
      },
      {
        id: "contacto",
        titulo: "Contacto",
        bloques: [
          "Por cualquier consulta sobre tus datos:",
          {
            lista: [
              `Email: ${C.email}`,
              `En el local: ${C.direccion}`,
            ],
          },
        ],
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Términos y condiciones
// ---------------------------------------------------------------------------

export function terminos(C: DatosComercio): DocumentoLegal {
  return {
    titulo: "Términos y condiciones",
    resumen: `Las reglas para usar la tienda online de ${C.nombre} y comprar en ${C.sitio}: precios, pagos, envíos, cambios y devoluciones.`,
    actualizado: "2026-12-21",
    secciones: [
      {
        id: "comercio",
        titulo: "Datos del comercio",
        bloques: [
          {
            lista: [
              `Nombre: ${C.nombre}`,
              `Razón social: ${C.razonSocial}`,
              `CUIT: ${C.cuit}`,
              `Domicilio: ${C.direccion}`,
              `Sitio web: ${C.sitio}`,
              `Email: ${C.email}`,
            ],
          },
        ],
      },
      {
        id: "uso",
        titulo: "Uso del sitio",
        bloques: [
          "Al navegar o comprar en la tienda aceptás estos términos y nuestra Política de privacidad. Si no estás de acuerdo, por favor no uses el sitio.",
          "Te pedimos que uses la tienda de buena fe: con datos reales, sin intentar dañar el sitio ni acceder a partes que no son públicas.",
        ],
      },
      {
        id: "cuenta",
        titulo: "Cuenta y compra como invitado",
        bloques: [
          "Podés comprar como invitado o tener una cuenta (con Google, o con tu email y un código que te mandamos) para ver tus pedidos y su estado y guardar tus datos de envío.",
          "Sos responsable de que los datos que cargás sean correctos, sobre todo la dirección de envío y el teléfono, y de cuidar el acceso a tu cuenta (por ejemplo, no compartir los códigos de ingreso que te mandamos).",
          "Podés eliminar tu cuenta cuando quieras desde Mi cuenta. Los pedidos que ya hiciste se conservan, como explica la Política de privacidad.",
        ],
      },
      {
        id: "precios",
        titulo: "Precios y stock",
        bloques: [
          {
            lista: [
              "Los precios están en pesos argentinos (ARS) e incluyen IVA.",
              "El costo de envío no está incluido en el precio del producto: se muestra aparte antes de pagar.",
              "Los precios y promociones pueden cambiar sin aviso, pero se respeta siempre el precio que figuraba cuando confirmaste la compra.",
              "Solo se puede comprar lo que tiene stock. Como el stock es el mismo que el del local, si al momento de confirmar el pago un producto se agotó, te avisamos y te devolvemos el dinero de ese producto.",
              "Las fotos son ilustrativas: los colores pueden verse un poco distintos según la pantalla.",
              "Si hay un error evidente en un precio (por ejemplo, un cero de menos), podemos cancelar la compra y devolverte el total.",
            ],
          },
        ],
      },
      {
        id: "pagos",
        titulo: "Medios de pago",
        bloques: [
          `Los pagos se hacen con ${C.procesador}, con tarjeta de crédito o débito. Las cuotas disponibles se ven al momento de pagar, y sus costos los define ${C.procesador} o tu banco.`,
          `Tu pedido queda confirmado cuando ${C.procesador} nos informa que el pago fue aprobado. Si el pago queda pendiente o es rechazado, el pedido no se prepara.`,
          ...(C.transferencia
            ? [
                `También podés pagar por transferencia${C.transferencia.descuento > 0 ? `, con ${C.transferencia.descuento}% de descuento sobre los productos (no incluye el envío; con un cupón, se calcula sobre el precio ya con el cupón)` : ""}. Al confirmar el pedido te mostramos los datos de la cuenta, el monto exacto y cuánto tiempo te guardamos los productos. Dentro de ese tiempo tenés que transferir y subir el comprobante; si no, la reserva vence.`,
                "En los pagos por transferencia, el pedido queda confirmado cuando verificamos que el dinero entró en la cuenta, no al recibir el comprobante.",
              ]
            : []),
          `Ante una devolución, el dinero se reintegra por el mismo medio de pago, en los plazos de ${C.procesador} y de la entidad emisora.`,
        ],
      },
      {
        id: "envios",
        titulo: "Envío a domicilio y retiro en el local",
        bloques: [
          "Al comprar elegís cómo recibir tu pedido:",
          {
            lista: [
              `Envío a domicilio: ${C.envioDomicilio}, precio fijo a cualquier lugar del país.${C.envioGratisDesde ? ` Es gratis en compras desde ${C.envioGratisDesde} (el monto se calcula sobre los productos, antes de aplicar cupones).` : ""} Te mandamos el código de seguimiento por email.${C.despacho ? ` Despachamos el pedido en ${C.despacho} desde que se aprueba el pago.` : ""} El plazo de entrega depende de la empresa de envíos y de la zona.`,
              `Retiro en el local: gratis, en ${C.direccion}. Te avisamos por email cuando está listo. Horarios: ${C.horarios}. Para retirar, presentá el número de pedido y el DNI de quien hizo la compra (o de la persona que autorices).`,
            ],
          },
          "Si el envío vuelve porque la dirección estaba mal o nadie lo recibió, coordinamos con vos un nuevo envío, que puede tener un nuevo costo.",
          "Al recibir el paquete, revisalo. Si llegó dañado o falta algo, avisanos dentro de las 48 horas con fotos.",
        ],
      },
      {
        id: "cambios",
        titulo: "Cambios y devoluciones",
        bloques: [
          {
            lista: [
              // Cambios por gusto: dependen de lo que elija el comercio (Configuración).
              C.cambiosDias > 0
                ? `Cambios por gusto: tenés ${diasCorridos(C.cambiosDias)} desde que recibís el producto para cambiarlo por otro (por ejemplo, si no te convenció el color o la medida). Tiene que estar sin uso, en perfecto estado y con su embalaje original.`
                : "Cambios por gusto: no aceptamos cambios de productos sin falla. Esto no afecta tu derecho de arrepentimiento ni la garantía por productos fallados, que se mantienen siempre.",
              // Lo que sigue es obligatorio por ley: no depende de la configuración.
              "Productos con falla: si un producto llega fallado o con un defecto, lo cambiamos o te devolvemos el dinero, sin costo para vos, según la garantía legal de la Ley 24.240 de Defensa del Consumidor.",
              C.cambiosDias > 0
                ? "Los cambios se pueden hacer en el local o por envío. Si el cambio no es por falla nuestra, el costo del envío lo paga el cliente."
                : "Los cambios por falla se pueden hacer en el local o por envío, sin costo para vos.",
              "Además, siempre podés arrepentirte de una compra online dentro de los 10 días corridos (ver \"Derecho de arrepentimiento\").",
            ],
          },
          `Para iniciar un cambio o devolución, escribinos a ${C.email} con tu número de pedido.`,
        ],
      },
      {
        id: "arrepentimiento",
        titulo: "Derecho de arrepentimiento",
        bloques: [
          "Si compraste por la tienda online, tenés derecho a arrepentirte de la compra dentro de los 10 días corridos desde que recibiste el producto, sin dar explicaciones y sin ningún costo (artículo 34 de la Ley 24.240 y artículo 1110 del Código Civil y Comercial).",
          {
            lista: [
              "Avisanos dentro de ese plazo por el \"Botón de arrepentimiento\" de la tienda o escribiendo a nuestro email.",
              "El producto tiene que volver en el mismo estado en que lo recibiste.",
              "Nos hacemos cargo de los gastos de devolución.",
              "Te devolvemos el total pagado, incluido el envío, por el mismo medio de pago.",
            ],
          },
          "Este derecho no se puede renunciar ni limitar.",
        ],
      },
      {
        id: "propiedad",
        titulo: "Propiedad intelectual",
        bloques: [
          `La marca ${C.nombre}, el logo, las fotos y los textos del sitio son de ${C.nombre} o se usan con permiso. No se pueden copiar ni usar con fines comerciales sin nuestra autorización.`,
        ],
      },
      {
        id: "responsabilidad",
        titulo: "Responsabilidad",
        bloques: [
          "Hacemos lo posible para que el sitio funcione siempre y la información sea correcta, pero puede haber interrupciones o errores. No respondemos por fallas de servicios de terceros (como el procesador de pagos, la empresa de envíos o tu proveedor de internet), sin perjuicio de los derechos que te da la Ley de Defensa del Consumidor.",
        ],
      },
      {
        id: "modificaciones",
        titulo: "Cambios en estos términos",
        bloques: [
          "Podemos actualizar estos términos. La versión nueva se publica en esta página con su fecha de \"Última actualización\" y se aplica a las compras hechas desde ese momento.",
        ],
      },
      {
        id: "ley",
        titulo: "Ley aplicable y contacto",
        bloques: [
          "Estos términos se rigen por las leyes de la República Argentina. Si tenés un reclamo, escribinos primero: lo vamos a resolver lo antes posible. También podés recurrir a Defensa del Consumidor.",
          {
            lista: [
              `Email: ${C.email}`,
              `En el local: ${C.direccion}`,
            ],
          },
        ],
      },
    ],
  };
}
