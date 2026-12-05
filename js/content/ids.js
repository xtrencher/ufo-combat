// Round 11: the ids of the vanilla blocks and items, fixed in one place so the content
// modules (built side by side) can refer to each other's things: a recipe in
// building.js uses iron_ingot from items-vanilla.js, a mob drop uses leather, a crop
// uses its seeds. An id never changes meaning once released. A block with
// variants (facing, open, half, growth stage) owns `n` consecutive ids starting at
// its constant (the order is described next to it); its owner module defines
// all of them. Owners: building.js (1024-1535), nature.js (blocks 1536-1791,
// items 400-479), containers.js (1792-1855), redstone.js (1856-2047),
// items-vanilla.js (items 320-399, 480-639). A module may add more ids in its
// own ranges (after these). Existing blocks keep their core ids (base.js BLOCK):
// oak planks 8, oak log 6, birch log 25, spruce (pine) log 27, ... ; items keep
// theirs (ITEM: stick 256, coal 257, gold ingot 259, apple 261, ...).
// White wool is the core WOOL (24); the plain terracotta is TERRACOTTA (31).
// A leaf module (imports nothing).

// ---- building.js blocks ----
export const SPRUCE_PLANKS = 1024;
export const BIRCH_PLANKS = 1025;
export const JUNGLE_PLANKS = 1026;
export const ACACIA_PLANKS = 1027;
export const DARK_OAK_PLANKS = 1028;
export const OAK_STAIRS = 1029; // 8 ids: base + facing (0 +Z,1 -Z,2 +X,3 -X) + 4*top-half
export const SPRUCE_STAIRS = 1037; // 8 ids: base + facing (0 +Z,1 -Z,2 +X,3 -X) + 4*top-half
export const BIRCH_STAIRS = 1045; // 8 ids: base + facing (0 +Z,1 -Z,2 +X,3 -X) + 4*top-half
export const JUNGLE_STAIRS = 1053; // 8 ids: base + facing (0 +Z,1 -Z,2 +X,3 -X) + 4*top-half
export const ACACIA_STAIRS = 1061; // 8 ids: base + facing (0 +Z,1 -Z,2 +X,3 -X) + 4*top-half
export const DARK_OAK_STAIRS = 1069; // 8 ids: base + facing (0 +Z,1 -Z,2 +X,3 -X) + 4*top-half
export const COBBLESTONE_STAIRS = 1077; // 8 ids: base + facing (0 +Z,1 -Z,2 +X,3 -X) + 4*top-half
export const STONE_STAIRS = 1085; // 8 ids: base + facing (0 +Z,1 -Z,2 +X,3 -X) + 4*top-half
export const STONE_BRICK_STAIRS = 1093; // 8 ids: base + facing (0 +Z,1 -Z,2 +X,3 -X) + 4*top-half
export const BRICK_STAIRS = 1101; // 8 ids: base + facing (0 +Z,1 -Z,2 +X,3 -X) + 4*top-half
export const SANDSTONE_STAIRS = 1109; // 8 ids: base + facing (0 +Z,1 -Z,2 +X,3 -X) + 4*top-half
export const MOSSY_COBBLESTONE_STAIRS = 1117; // 8 ids: base + facing (0 +Z,1 -Z,2 +X,3 -X) + 4*top-half
export const OAK_SLAB = 1125; // 2 ids: bottom, top (a double slab is the full block)
export const SPRUCE_SLAB = 1127; // 2 ids: bottom, top (a double slab is the full block)
export const BIRCH_SLAB = 1129; // 2 ids: bottom, top (a double slab is the full block)
export const JUNGLE_SLAB = 1131; // 2 ids: bottom, top (a double slab is the full block)
export const ACACIA_SLAB = 1133; // 2 ids: bottom, top (a double slab is the full block)
export const DARK_OAK_SLAB = 1135; // 2 ids: bottom, top (a double slab is the full block)
export const COBBLESTONE_SLAB = 1137; // 2 ids: bottom, top (a double slab is the full block)
export const STONE_SLAB = 1139; // 2 ids: bottom, top (a double slab is the full block)
export const STONE_BRICK_SLAB = 1141; // 2 ids: bottom, top (a double slab is the full block)
export const BRICK_SLAB = 1143; // 2 ids: bottom, top (a double slab is the full block)
export const SANDSTONE_SLAB = 1145; // 2 ids: bottom, top (a double slab is the full block)
export const MOSSY_COBBLESTONE_SLAB = 1147; // 2 ids: bottom, top (a double slab is the full block)
export const SMOOTH_STONE_SLAB = 1149; // 2 ids: bottom, top (a double slab is the full block)
export const OAK_FENCE = 1151;
export const SPRUCE_FENCE = 1152;
export const BIRCH_FENCE = 1153;
export const JUNGLE_FENCE = 1154;
export const ACACIA_FENCE = 1155;
export const DARK_OAK_FENCE = 1156;
export const OAK_FENCE_GATE = 1157; // 8 ids: facing (4) x open
export const SPRUCE_FENCE_GATE = 1165; // 8 ids: facing (4) x open
export const BIRCH_FENCE_GATE = 1173; // 8 ids: facing (4) x open
export const JUNGLE_FENCE_GATE = 1181; // 8 ids: facing (4) x open
export const ACACIA_FENCE_GATE = 1189; // 8 ids: facing (4) x open
export const DARK_OAK_FENCE_GATE = 1197; // 8 ids: facing (4) x open
export const COBBLESTONE_WALL = 1205;
export const MOSSY_COBBLESTONE_WALL = 1206;
export const STONE_BRICK_WALL = 1207;
export const BRICK_WALL = 1208;
export const SANDSTONE_WALL = 1209;
export const OAK_DOOR = 1210; // 16 ids: facing (4) x open (2) x upper half (2)
export const SPRUCE_DOOR = 1226; // 16 ids: facing (4) x open (2) x upper half (2)
export const BIRCH_DOOR = 1242; // 16 ids: facing (4) x open (2) x upper half (2)
export const IRON_DOOR = 1258; // 16 ids: facing (4) x open (2) x upper half (2)
export const OAK_TRAPDOOR = 1274; // 16 ids: facing (4) x open (2) x top half (2)
export const IRON_TRAPDOOR = 1290; // 16 ids: facing (4) x open (2) x top half (2)
export const LADDER = 1306; // 4 ids: facing
export const GLASS_PANE = 1310;
export const IRON_BARS = 1311;
export const RED_BED = 1312; // 8 ids: facing (4) x head (2)
export const STONE_BRICKS = 1320;
export const MOSSY_STONE_BRICKS = 1321;
export const CRACKED_STONE_BRICKS = 1322;
export const CHISELED_STONE_BRICKS = 1323;
export const SMOOTH_STONE = 1324;
export const MOSSY_COBBLESTONE = 1325;
export const GRANITE = 1326;
export const POLISHED_GRANITE = 1327;
export const DIORITE = 1328;
export const POLISHED_DIORITE = 1329;
export const ANDESITE = 1330;
export const POLISHED_ANDESITE = 1331;
export const SANDSTONE = 1332;
export const CUT_SANDSTONE = 1333;
export const CHISELED_SANDSTONE = 1334;
export const SMOOTH_SANDSTONE = 1335;
export const BOOKSHELF = 1336;
export const LANTERN = 1337;
export const ORANGE_WOOL = 1338;
export const MAGENTA_WOOL = 1339;
export const LIGHT_BLUE_WOOL = 1340;
export const YELLOW_WOOL = 1341;
export const LIME_WOOL = 1342;
export const PINK_WOOL = 1343;
export const GRAY_WOOL = 1344;
export const LIGHT_GRAY_WOOL = 1345;
export const CYAN_WOOL = 1346;
export const PURPLE_WOOL = 1347;
export const BLUE_WOOL = 1348;
export const BROWN_WOOL = 1349;
export const GREEN_WOOL = 1350;
export const RED_WOOL = 1351;
export const BLACK_WOOL = 1352;
export const WHITE_TERRACOTTA = 1353;
export const ORANGE_TERRACOTTA = 1354;
export const MAGENTA_TERRACOTTA = 1355;
export const LIGHT_BLUE_TERRACOTTA = 1356;
export const YELLOW_TERRACOTTA = 1357;
export const LIME_TERRACOTTA = 1358;
export const PINK_TERRACOTTA = 1359;
export const GRAY_TERRACOTTA = 1360;
export const LIGHT_GRAY_TERRACOTTA = 1361;
export const CYAN_TERRACOTTA = 1362;
export const PURPLE_TERRACOTTA = 1363;
export const BLUE_TERRACOTTA = 1364;
export const BROWN_TERRACOTTA = 1365;
export const GREEN_TERRACOTTA = 1366;
export const RED_TERRACOTTA = 1367;
export const BLACK_TERRACOTTA = 1368;
export const WHITE_CONCRETE = 1369;
export const ORANGE_CONCRETE = 1370;
export const MAGENTA_CONCRETE = 1371;
export const LIGHT_BLUE_CONCRETE = 1372;
export const YELLOW_CONCRETE = 1373;
export const LIME_CONCRETE = 1374;
export const PINK_CONCRETE = 1375;
export const GRAY_CONCRETE = 1376;
export const LIGHT_GRAY_CONCRETE = 1377;
export const CYAN_CONCRETE = 1378;
export const PURPLE_CONCRETE = 1379;
export const BLUE_CONCRETE = 1380;
export const BROWN_CONCRETE = 1381;
export const GREEN_CONCRETE = 1382;
export const RED_CONCRETE = 1383;
export const BLACK_CONCRETE = 1384;
export const WHITE_CARPET = 1385;
export const ORANGE_CARPET = 1386;
export const MAGENTA_CARPET = 1387;
export const LIGHT_BLUE_CARPET = 1388;
export const YELLOW_CARPET = 1389;
export const LIME_CARPET = 1390;
export const PINK_CARPET = 1391;
export const GRAY_CARPET = 1392;
export const LIGHT_GRAY_CARPET = 1393;
export const CYAN_CARPET = 1394;
export const PURPLE_CARPET = 1395;
export const BLUE_CARPET = 1396;
export const BROWN_CARPET = 1397;
export const GREEN_CARPET = 1398;
export const RED_CARPET = 1399;
export const BLACK_CARPET = 1400;
// (building.js blocks, more in its own range: OAK_DOOR_RIGHT 1401, SPRUCE_DOOR_RIGHT 1417,
// BIRCH_DOOR_RIGHT 1433, IRON_DOOR_RIGHT 1449 (16 ids each: the doors hinged on the
// right, laid out as the doors'), LANTERN_HANGING 1465; next free 1466)

// ---- nature.js blocks ----
export const REDSTONE_ORE = 1536; // 2 ids: unlit, lit
export const LAPIS_ORE = 1538;
export const EMERALD_ORE = 1539;
export const COPPER_ORE = 1540;
export const IRON_BLOCK = 1541;
export const GOLD_BLOCK = 1542;
export const DIAMOND_BLOCK = 1543;
export const EMERALD_BLOCK = 1544;
export const LAPIS_BLOCK = 1545;
export const REDSTONE_BLOCK = 1546;
export const COAL_BLOCK = 1547;
export const COPPER_BLOCK = 1548;
export const LAVA = 1549;
export const OBSIDIAN = 1550;
export const FIRE = 1551;
export const CLAY = 1552;
export const RED_SAND = 1553;
export const ICE = 1554;
export const PACKED_ICE = 1555;
export const SNOW_LAYER = 1556; // 8 ids: 1-8 layers
export const FARMLAND = 1564; // 2 ids: dry, wet
export const WHEAT_CROP = 1566; // 8 ids: growth stage 0-7
export const CARROTS = 1574; // 4 ids: stage
export const POTATOES = 1578; // 4 ids: stage
export const BEETROOTS = 1582; // 4 ids: stage
export const SUGAR_CANE = 1586;
export const PUMPKIN = 1587;
export const CARVED_PUMPKIN = 1588; // 4 ids: facing
export const JACK_O_LANTERN = 1592; // 4 ids: facing
export const MELON = 1596;
export const PUMPKIN_STEM = 1597; // 8 ids: stage
export const MELON_STEM = 1605; // 8 ids: stage
export const OAK_SAPLING = 1613;
export const SPRUCE_SAPLING = 1614;
export const BIRCH_SAPLING = 1615;
export const JUNGLE_SAPLING = 1616;
export const ACACIA_SAPLING = 1617;
export const DARK_OAK_SAPLING = 1618;
export const JUNGLE_LOG = 1619;
export const ACACIA_LOG = 1620;
export const DARK_OAK_LOG = 1621;
export const JUNGLE_LEAVES = 1622;
export const ACACIA_LEAVES = 1623;
export const DARK_OAK_LEAVES = 1624;
export const BROWN_MUSHROOM = 1625;
export const RED_MUSHROOM = 1626;
export const BLUE_ORCHID = 1627;
export const ALLIUM = 1628;
export const AZURE_BLUET = 1629;
export const RED_TULIP = 1630;
export const ORANGE_TULIP = 1631;
export const WHITE_TULIP = 1632;
export const PINK_TULIP = 1633;
export const OXEYE_DAISY = 1634;
export const CORNFLOWER = 1635;
export const LILY_OF_THE_VALLEY = 1636;
export const FERN = 1637;
export const LILY_PAD = 1638;
export const VINE = 1639; // 4 ids: facing (the wall it hangs on)
export const COBWEB = 1643;
export const PODZOL = 1644;
export const MYCELIUM = 1645;
export const COARSE_DIRT = 1646;
export const DIRT_PATH = 1647;
export const HAY_BLOCK = 1648;
export const SPONGE = 1649;
export const MOSSY_STONE = 1650;
// (nature.js blocks: next free 1651)

// ---- containers.js blocks ----
export const FURNACE = 1792; // 8 ids: facing (4) x lit
export const ENCHANTING_TABLE = 1800;
export const ANVIL = 1801; // 4 ids: facing
export const BREWING_STAND = 1805;
export const CAULDRON = 1806; // 4 ids: water level 0-3
export const BARREL = 1810;
// (containers.js blocks: next free 1811)

// ---- redstone.js blocks ----
export const REDSTONE_WIRE = 1856; // 16 ids: power 0-15
export const REDSTONE_TORCH = 1872; // 2 ids: lit, unlit (standing)
export const REDSTONE_WALL_TORCH = 1874; // 8 ids: facing (4) x lit
export const LEVER = 1882; // 16 ids: facing/attachment (8) x on
export const STONE_BUTTON = 1898; // 16 ids: facing (8) x pressed
export const OAK_BUTTON = 1914; // 16 ids: facing (8) x pressed
export const STONE_PRESSURE_PLATE = 1930; // 2 ids: up, down
export const OAK_PRESSURE_PLATE = 1932; // 2 ids: up, down
export const REDSTONE_LAMP = 1934; // 2 ids: off, on
export const REPEATER = 1936; // 32 ids: facing (4) x delay (4) x powered
export const PISTON = 1968; // 12 ids: facing (6) x extended
export const STICKY_PISTON = 1980; // 12 ids: facing (6) x extended
export const PISTON_HEAD = 1992; // 12 ids: facing (6) x sticky
export const TNT = 2004;
export const NOTE_BLOCK = 2005;
// (redstone.js blocks: next free 2006)

// ---- nature.js items ----
export const WHEAT_SEEDS = 400;
export const WHEAT = 401;
export const BEETROOT_SEEDS = 402;
export const BEETROOT = 403;
export const CARROT = 404;
export const POTATO = 405;
export const POISONOUS_POTATO = 406;
export const MELON_SEEDS = 407;
export const PUMPKIN_SEEDS = 408;
export const MELON_SLICE = 409;
export const SUGAR = 410;
export const BONE_MEAL = 411;
export const CLAY_BALL = 412;
export const BRICK = 413;
export const SNOWBALL = 414;
export const COCOA_BEANS = 415;
// (nature.js items: next free 416)

// ---- items-vanilla.js items ----
export const IRON_INGOT = 320;
export const IRON_NUGGET = 321;
export const GOLD_NUGGET = 322;
export const DIAMOND = 323;
export const EMERALD = 324;
export const LAPIS_LAZULI = 325;
export const REDSTONE = 326;
export const COPPER_INGOT = 327;
export const RAW_IRON = 328;
export const RAW_GOLD = 329;
export const RAW_COPPER = 330;
export const FLINT = 331;
export const CHARCOAL = 332;
export const LEATHER = 333;
export const FEATHER = 334;
export const STRING = 335;
export const BONE = 336;
export const GUNPOWDER = 337;
export const ROTTEN_FLESH = 338;
export const EGG = 339;
export const SLIME_BALL = 340;
export const ENDER_PEARL = 341;
export const SPIDER_EYE = 342;
export const PAPER = 343;
export const BOOK = 344;
export const GLASS_BOTTLE = 345;
export const BOWL = 346;
export const BREAD = 347;
export const BEEF = 348;
export const COOKED_BEEF = 349;
export const PORKCHOP = 350;
export const COOKED_PORKCHOP = 351;
export const CHICKEN = 352;
export const COOKED_CHICKEN = 353;
export const MUTTON = 354;
export const COOKED_MUTTON = 355;
export const COD = 356;
export const COOKED_COD = 357;
export const SALMON = 358;
export const COOKED_SALMON = 359;
export const BAKED_POTATO = 360;
export const COOKIE = 361;
export const PUMPKIN_PIE = 362;
export const MUSHROOM_STEW = 363;
export const BEETROOT_SOUP = 364;
export const GOLDEN_CARROT = 365;
export const BUCKET = 366;
export const WATER_BUCKET = 367;
export const LAVA_BUCKET = 368;
export const MILK_BUCKET = 369;
export const FLINT_AND_STEEL = 370;
export const SHEARS = 371;
export const FISHING_ROD = 372;
export const ARROW = 373;
export const COMPASS = 374;
export const CLOCK = 375;
export const GOLDEN_SWORD = 376;
export const GOLDEN_PICKAXE = 377;
export const GOLDEN_AXE = 378;
export const GOLDEN_SHOVEL = 379;
export const GOLDEN_HOE = 380;
export const WOODEN_HOE = 381;
export const STONE_HOE = 382;
export const IRON_HOE = 383;
export const DIAMOND_HOE = 384;
export const CHAINMAIL_HELMET = 385;
export const CHAINMAIL_CHESTPLATE = 386;
export const CHAINMAIL_LEGGINGS = 387;
export const CHAINMAIL_BOOTS = 388;
export const SHIELD = 389;
export const CAKE = 390;
export const ENCHANTED_BOOK = 391;
export const POTION = 392;
export const EXPERIENCE_BOTTLE = 393;
// (items-vanilla.js items: next free 394)

// ---- nether.js blocks (Round 12: blocks 2304-2559) ----
export const NETHERRACK = 2304;
export const SOUL_SAND = 2305;
export const SOUL_SOIL = 2306;
export const GLOWSTONE = 2307;
export const NETHER_QUARTZ_ORE = 2308;
export const NETHER_GOLD_ORE = 2309;
export const ANCIENT_DEBRIS = 2310;
export const MAGMA_BLOCK = 2311;
export const BASALT = 2312;
export const POLISHED_BASALT = 2313;
export const SMOOTH_BASALT = 2314;
export const BLACKSTONE = 2315;
export const GILDED_BLACKSTONE = 2316;
export const POLISHED_BLACKSTONE = 2317;
export const POLISHED_BLACKSTONE_BRICKS = 2318;
export const CRACKED_POLISHED_BLACKSTONE_BRICKS = 2319;
export const CHISELED_POLISHED_BLACKSTONE = 2320;
export const NETHER_BRICKS = 2321;
export const CRACKED_NETHER_BRICKS = 2322;
export const CHISELED_NETHER_BRICKS = 2323;
export const RED_NETHER_BRICKS = 2324;
export const NETHER_WART = 2325; // 4 ids: age 0-3 (the first is the item, planted on soul sand)
export const CRIMSON_NYLIUM = 2329;
export const WARPED_NYLIUM = 2330;
export const CRIMSON_STEM = 2331;
export const WARPED_STEM = 2332;
export const STRIPPED_CRIMSON_STEM = 2333;
export const STRIPPED_WARPED_STEM = 2334;
export const CRIMSON_HYPHAE = 2335;
export const WARPED_HYPHAE = 2336;
export const CRIMSON_PLANKS = 2337;
export const WARPED_PLANKS = 2338;
export const CRIMSON_FUNGUS = 2339;
export const WARPED_FUNGUS = 2340;
export const CRIMSON_ROOTS = 2341;
export const WARPED_ROOTS = 2342;
export const NETHER_SPROUTS = 2343;
export const NETHER_WART_BLOCK = 2344;
export const WARPED_WART_BLOCK = 2345;
export const SHROOMLIGHT = 2346;
export const WEEPING_VINES = 2347; // 2 ids: the tip, the vine above it
export const TWISTING_VINES = 2349; // 2 ids: the tip, the vine below it
export const CRYING_OBSIDIAN = 2351;
export const RESPAWN_ANCHOR = 2352; // 5 ids: charges 0-4
export const NETHER_PORTAL = 2357; // 2 ids: the portal's plane along x, along z
export const QUARTZ_BLOCK = 2359;
export const CHISELED_QUARTZ_BLOCK = 2360;
export const QUARTZ_PILLAR = 2361;
export const QUARTZ_BRICKS = 2362;
export const SMOOTH_QUARTZ = 2363;
export const NETHERITE_BLOCK = 2364;
export const SOUL_FIRE = 2365;
export const BONE_BLOCK = 2366;
export const BLAZE_SPAWNER = 2367; // (a monster spawner of blazes: js/structures.js runs it)
export const SMITHING_TABLE = 2368;
export const NETHER_BRICK_STAIRS = 2369; // 8 ids: base + facing (0 +Z,1 -Z,2 +X,3 -X) + 4*top-half
export const RED_NETHER_BRICK_STAIRS = 2377; // 8 ids, as above
export const BLACKSTONE_STAIRS = 2385; // 8 ids, as above
export const POLISHED_BLACKSTONE_STAIRS = 2393; // 8 ids, as above
export const POLISHED_BLACKSTONE_BRICK_STAIRS = 2401; // 8 ids, as above
export const QUARTZ_STAIRS = 2409; // 8 ids, as above
export const CRIMSON_STAIRS = 2417; // 8 ids, as above
export const WARPED_STAIRS = 2425; // 8 ids, as above
export const NETHER_BRICK_SLAB = 2433; // 2 ids: bottom, top (a double slab is the full block)
export const RED_NETHER_BRICK_SLAB = 2435; // 2 ids, as above
export const BLACKSTONE_SLAB = 2437; // 2 ids, as above
export const POLISHED_BLACKSTONE_SLAB = 2439; // 2 ids, as above
export const POLISHED_BLACKSTONE_BRICK_SLAB = 2441; // 2 ids, as above
export const QUARTZ_SLAB = 2443; // 2 ids, as above
export const CRIMSON_SLAB = 2445; // 2 ids, as above
export const WARPED_SLAB = 2447; // 2 ids, as above
export const NETHER_BRICK_FENCE = 2449;
export const CRIMSON_FENCE = 2450;
export const WARPED_FENCE = 2451;
export const CRIMSON_FENCE_GATE = 2452; // 8 ids: facing (4) x open
export const WARPED_FENCE_GATE = 2460; // 8 ids: facing (4) x open
export const NETHER_BRICK_WALL = 2468;
export const RED_NETHER_BRICK_WALL = 2469;
export const BLACKSTONE_WALL = 2470;
export const POLISHED_BLACKSTONE_WALL = 2471;
export const POLISHED_BLACKSTONE_BRICK_WALL = 2472;
// (nether.js blocks: next free 2473)

// ---- nether.js items (Round 12: items 768-863) ----
// (The blaze's, the ghast's and the magma cube's drops are here for the
// creatures' part; the gold nugget is items-vanilla.js's GOLD_NUGGET.)
export const QUARTZ = 768; // (Nether Quartz)
export const GLOWSTONE_DUST = 769;
export const BLAZE_ROD = 770;
export const BLAZE_POWDER = 771;
export const GHAST_TEAR = 772;
export const MAGMA_CREAM = 773;
export const NETHER_BRICK = 774; // (the item: four make the block)
export const NETHERITE_SCRAP = 775;
export const NETHERITE_INGOT = 776;
export const NETHERITE_SWORD = 777;
export const NETHERITE_PICKAXE = 778;
export const NETHERITE_AXE = 779;
export const NETHERITE_SHOVEL = 780;
export const NETHERITE_HOE = 781;
export const NETHERITE_HELMET = 782;
export const NETHERITE_CHESTPLATE = 783;
export const NETHERITE_LEGGINGS = 784;
export const NETHERITE_BOOTS = 785;
export const FIRE_CHARGE = 786;
export const NETHERITE_UPGRADE = 787; // (the Netherite Upgrade smithing template)
export const AWKWARD_POTION = 788; // (nether wart in a water bottle: the base of most potions, js/brewing.js)
export const MUNDANE_POTION = 789;
export const THICK_POTION = 790;
// (nether.js items: next free 791)

// ---- end.js blocks (Round 12: blocks 2560-2815) ----
export const END_STONE = 2560;
export const END_STONE_BRICKS = 2561;
export const END_STONE_BRICK_STAIRS = 2562; // 8 ids: base + facing (0 +Z,1 -Z,2 +X,3 -X) + 4*top-half
export const END_STONE_BRICK_SLAB = 2570; // 2 ids: bottom, top (a double slab is the full block)
export const END_STONE_BRICK_WALL = 2572;
export const PURPUR_BLOCK = 2573;
export const PURPUR_PILLAR = 2574; // 3 ids: along y, x, z
export const PURPUR_STAIRS = 2577; // 8 ids, as the stairs above
export const PURPUR_SLAB = 2585; // 2 ids, as the slabs above
export const END_ROD = 2587; // 6 ids: pointing along FACE order (+X, -X, +Y, -Y, +Z, -Z)
export const CHORUS_PLANT = 2593;
export const CHORUS_FLOWER = 2594; // 6 ids: age 0-5 (5: dead, it grows no more)
export const DRAGON_EGG = 2600;
export const END_PORTAL_FRAME = 2601; // 8 ids: facing (0 +Z,1 -Z,2 +X,3 -X: toward the portal) + 4 * with an eye
export const END_PORTAL = 2609;
export const END_GATEWAY = 2610;
export const DRAGON_HEAD = 2611; // 4 ids: facing (the way it looks)
export const SILVERFISH_SPAWNER = 2615; // (a monster spawner of silverfish: the strongholds' portal room)
// (end.js blocks: next free 2616)

// ---- end.js items (Round 12: items 864-959) ----
export const EYE_OF_ENDER = 864;
export const DRAGON_BREATH = 865;
export const CHORUS_FRUIT = 866;
export const POPPED_CHORUS_FRUIT = 867;
export const SHULKER_SHELL = 868;
export const ELYTRA = 869;
export const END_CRYSTAL = 870;
// (end.js items: next free 871; Round 23: 904-911 are the cars', content/cars.js)

// ---- workstations.js blocks (Round 12: blocks 2816-2879) ----
// (Facings as the furnace's: 0 +Z, 1 -Z, 2 +X, 3 -X, where the front looks.)
export const CHEST_DOUBLE = 2816; // 8 ids: a double chest's halves: facing (4) + 4 * the right half (seen from the front; its other half on its left)
export const SMOKER = 2824; // 8 ids: facing (4) x lit
export const BLAST_FURNACE = 2832; // 8 ids: facing (4) x lit
export const CAMPFIRE = 2840; // 4 ids: the lower logs along x (0) or z (1) + 2 * unlit
export const SOUL_CAMPFIRE = 2844; // 4 ids, as the campfire
export const COMPOSTER = 2848; // 9 ids: level 0-7, 8 ready (bone meal)
export const GRINDSTONE = 2857; // 2 ids: the wheel's axle along x, along z
export const STONECUTTER = 2859; // 2 ids: the saw along x, along z
export const LECTERN = 2861; // 4 ids: facing
export const FLETCHING_TABLE = 2865;
export const CARTOGRAPHY_TABLE = 2866;
export const LOOM = 2867; // 4 ids: facing
export const BELL = 2871; // 2 ids: the bar along x, along z
export const SHULKER_BOX = 2873; // 2 ids: the item, the box placed (its contents ride in the item: tag.items)
// (workstations.js blocks: next free 2875)

// ---- gadgets.js blocks (Round 12: blocks 2944-3071) ----
// (Facings: "facing (4)" is building.js's, 0 +Z, 1 -Z, 2 +X, 3 -X; "FACE
// order" is +X, -X, +Y, -Y, +Z, -Z.)
export const HOPPER = 2944; // 5 ids: where it passes items on: 0 down, 1 + facing (4) to that side
export const DROPPER = 2949; // 6 ids: the way it throws (FACE order)
export const DISPENSER = 2955; // 6 ids, as the dropper
export const OBSERVER = 2961; // 12 ids: the way its face looks (FACE order) + 6 while its pulse is on
export const TRIPWIRE_HOOK = 2973; // 16 ids: facing (4: out of its wall, along its string) + 4 attached + 8 pulled (powered)
export const TRIPWIRE = 2989; // 2 ids: loose, attached (a line between two hooks)
export const ITEM_FRAME = 2991; // 6 ids: the way it faces out (FACE order; it hangs on the block behind)
export const ARMOR_STAND = 2997; // 8 ids: turned (eighths of a turn from +Z toward +X): the stand's lower block
export const ARMOR_STAND_TOP = 3005; // (its upper block: drawn with the lower one)
export const POTTED_MORE = 3006; // 8 ids: potted dark oak sapling, fern, dead bush, bamboo, crimson fungus, warped fungus, crimson roots, warped roots
export const BAMBOO_SAPLING = 3014; // (the bamboo shoot; its item is bamboo)
export const BAMBOO = 3015; // 6 ids: leaves (0 none, 1 small, 2 large) + 3 when thick (the item: the first)
export const BAMBOO_BLOCK = 3021;
export const SCAFFOLDING = 3022; // 7 ids: distance 0-6 from what holds it up (the item: the first)
// (gadgets.js blocks: next free 3029)

// ---- transport.js blocks (Round 12: blocks 2880-2943) ----
// (A rail's shape, as vanilla's RailShape: 0 north-south, 1 east-west, 2-5
// ascending east, west, north, south (rising toward that side), 6-9 the
// curves south-east, south-west, north-west, north-east. North is -Z.)
export const RAIL = 2880; // 10 ids: shape 0-9
export const POWERED_RAIL = 2890; // 12 ids: shape 0-5 (no curves) + 6 * powered
export const DETECTOR_RAIL = 2902; // 12 ids: shape 0-5 + 6 * a cart on it (giving power)
export const ACTIVATOR_RAIL = 2914; // 12 ids: shape 0-5 + 6 * powered
// (transport.js blocks: next free 2926)

// ---- transport.js items (Round 12: items 960-991) ----
export const OAK_BOAT = 960; // 6 ids: oak, spruce, birch, jungle, acacia, dark oak
export const OAK_CHEST_BOAT = 966; // 6 ids: the same woods
export const MINECART = 972;
export const CHEST_MINECART = 973;
// (transport.js items: next free 974)
