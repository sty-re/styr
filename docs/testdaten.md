# Testdaten

`app/werkzeuge/testdaten.ts` spielt für `npm run dev` und die
Oberflächentests einen ausgedachten Haushalt ein (Personen `anna` und
`ben`, Liste, Vorrat, Rezepte, Essensplan). Mit `TESTDATEN_FOTOS=aus`
lädt es keine Fotos.

Mehrere Lizenzen der Fotos verlangen die Namensnennung, deshalb stehen
hier alle Fotos, die Styr-Testdaten je benutzt haben. Was auf einer
laufenden Instanz eingespielt wurde, gehört nicht ins Repo; die Skripte
dafür sind nicht mehr hier, die Quellen der Fotos bleiben.

## Lasagne in den lokalen Testdaten (2026-12-07)

`testdaten.ts` lädt beim Einspielen vier Fotos aus Wikimedia Commons
(1280-px-Vorschau) für das Beispielrezept Lasagne.

| Wofür | Datei | Urheber | Lizenz |
|---|---|---|---|
| Titelbild | [Lasagna bolognese.jpg](https://commons.wikimedia.org/wiki/File:Lasagna_bolognese.jpg) | Sambawamba | CC BY-SA 4.0 |
| Schritt 1 | [Chopped Onions.JPG](https://commons.wikimedia.org/wiki/File:Chopped_Onions.JPG) | DrCruse | CC BY-SA 3.0 |
| Schritt 3 | [Cooking oturtma.jpg](https://commons.wikimedia.org/wiki/File:Cooking_oturtma.jpg) | E4024 | CC BY-SA 4.0 |
| Schritt 9 | [Lasagne in roaster.jpg](https://commons.wikimedia.org/wiki/File:Lasagne_in_roaster.jpg) | User:Løken | CC BY-SA 3.0 |

Dieselben Fotos sind auf den Bildschirmfotos von sty.re und docs.sty.re
und im README zu sehen (`website/bilder/`):

| Foto | Auf den Bildern |
|---|---|
| Lasagna bolognese.jpg | `heute`, `essen`, `rezept`, `editor` |
| Chopped Onions.JPG | `editor`, `aufnehmen` |
| Cooking oturtma.jpg | `editor`, `zeitplan` |

Die Kochbuchseite auf `abfotografieren` ist kein fremdes Foto, sie kommt
aus `website/werkzeuge/kochbuchseite.mjs`.

## Titelbilder der Test-Rezepte (2026-12-05)

Auf einer Instanz als 1280-px-Vorschau eingespielt.

| Rezept | Datei | Urheber | Lizenz |
|---|---|---|---|
| Linsen-Dal | [North Indian vegetarian meal with yellow dal tadka, butter naan, and green chutney in a restaurant in Paris, France.jpg](https://commons.wikimedia.org/wiki/File:North_Indian_vegetarian_meal_with_yellow_dal_tadka,_butter_naan,_and_green_chutney_in_a_restaurant_in_Paris,_France.jpg) | Dev Jadiya | CC BY-SA 4.0 |
| Pfannkuchen | [Pfannkuchen mit Zucker.jpg](https://commons.wikimedia.org/wiki/File:Pfannkuchen_mit_Zucker.jpg) | Jan Homann | Public domain |
| Gemüselasagne | [Vegetable lasagne, Hahn.jpg](https://commons.wikimedia.org/wiki/File:Vegetable_lasagne,_Hahn.jpg) | Gerda Arendt | CC0 |
| Lachs mit Zitronenreis | [Grilled Salmon & Black Sweet Rice (9638954931).jpg](https://commons.wikimedia.org/wiki/File:Grilled_Salmon_%26_Black_Sweet_Rice_(9638954931).jpg) | Prayitno / Thank you for (12 millions +) view from Los Angeles, USA | CC BY 2.0 |
| Chili sin Carne | [Chilli sine carne Zur Tanne Harsdorf.jpg](https://commons.wikimedia.org/wiki/File:Chilli_sine_carne_Zur_Tanne_Harsdorf.jpg) | Benreis | CC BY-SA 4.0 |
| Zucchini-Frittata | [Frittata - Bam's Kitchen 2024-04-02.jpg](https://commons.wikimedia.org/wiki/File:Frittata_-_Bam%27s_Kitchen_2024-04-02.jpg) | Andy Li | CC0 |
| Bananenbrot | [Banana bread loaf, October 2008.jpg](https://commons.wikimedia.org/wiki/File:Banana_bread_loaf,_October_2008.jpg) | Whitney | CC BY 2.0 |
| Overnight Oats | [Muesli with Berries.jpg](https://commons.wikimedia.org/wiki/File:Muesli_with_Berries.jpg) | David Stewart | CC BY 2.0 |
| Tomatensuppe | [Tomato soup, Turkish style.jpg](https://commons.wikimedia.org/wiki/File:Tomato_soup,_Turkish_style.jpg) | E4024 | CC BY-SA 4.0 |
| Risotto mit Erbsen | [Risi e bisi.JPG](https://commons.wikimedia.org/wiki/File:Risi_e_bisi.JPG) | Ilaria22 | CC BY-SA 3.0 |
| Spaghetti Bolognese | [Spaghetti Bolognese - Figaros, Brighton 2023-10-06.jpg](https://commons.wikimedia.org/wiki/File:Spaghetti_Bolognese_-_Figaros,_Brighton_2023-10-06.jpg) | Andy Li | CC0 |
| Hähnchen-Curry | [Chicken curry served in an Indonesian restaurant; February 2010.jpg](https://commons.wikimedia.org/wiki/File:Chicken_curry_served_in_an_Indonesian_restaurant;_February_2010.jpg) | Alpha from Melbourne, Australia | CC BY-SA 2.0 |
| Ofenkartoffeln mit Quark | [Baked potato with quark, Oberauroff.jpg](https://commons.wikimedia.org/wiki/File:Baked_potato_with_quark,_Oberauroff.jpg) | Gerda Arendt | CC BY-SA 4.0 |
| Penne all’arrabbiata | [Penne Arrabbiata.jpg](https://commons.wikimedia.org/wiki/File:Penne_Arrabbiata.jpg) | Petar Milošević | CC BY-SA 4.0 |

## Fotos zu einzelnen Schritten (2026-12-06)

16 Fotos für Schritte, an denen ein Foto den Zustand zeigt, in 12 der
14 Test-Rezepte, ebenfalls als 1280-px-Vorschau auf einer Instanz
eingespielt.

| Rezept | Schritt | Datei | Urheber | Lizenz |
|---|---|---|---|---|
| Chili sin Carne | 2 | [Chili cooking.jpg](https://commons.wikimedia.org/wiki/File:Chili_cooking.jpg) | jeffreyw | CC BY 2.0 |
| Gemüselasagne | 1 | [Stir Fry Vegetables in Pan - 49825787163.jpg](https://commons.wikimedia.org/wiki/File:Stir_Fry_Vegetables_in_Pan_-_49825787163.jpg) | Alabama Extension | CC0 |
| Gemüselasagne | 3 | [Lasagne in roaster.jpg](https://commons.wikimedia.org/wiki/File:Lasagne_in_roaster.jpg) | User:Løken | CC BY-SA 3.0 |
| Hähnchen-Curry | 3 | [Midnight curry with mixed Goan spices and vegetables pan-stirred.jpg](https://commons.wikimedia.org/wiki/File:Midnight_curry_with_mixed_Goan_spices_and_vegetables_pan-stirred.jpg) | Voxbyrox | CC BY-SA 4.0 |
| Lachs mit Zitronenreis | 2 | [Fried Salmon.jpg](https://commons.wikimedia.org/wiki/File:Fried_Salmon.jpg) | Pannet | CC BY 4.0 |
| Linsen-Dal | 2 | [Dal curry 20230930.jpg](https://commons.wikimedia.org/wiki/File:Dal_curry_20230930.jpg) | Vis M | CC BY-SA 4.0 |
| Ofenkartoffeln mit Quark | 1 | [Four Maris Piper potatoes, one halved.jpg](https://commons.wikimedia.org/wiki/File:Four_Maris_Piper_potatoes,_one_halved.jpg) | Ben Harris | CC0 |
| Overnight Oats | 2 | [Protein overnight oats.jpg](https://commons.wikimedia.org/wiki/File:Protein_overnight_oats.jpg) | Nervy8924 | CC BY-SA 4.0 |
| Pfannkuchen | 1 | [Kids Cooking (Team Nutrition) (20210820-FNS-UNC-0027).jpg](https://commons.wikimedia.org/wiki/File:Kids_Cooking_(Team_Nutrition)_(20210820-FNS-UNC-0027).jpg) | USDAgov | Public domain |
| Pfannkuchen | 3 | [Pancake in frying pan.jpg](https://commons.wikimedia.org/wiki/File:Pancake_in_frying_pan.jpg) | Linsenhejhej | CC BY-SA 3.0 |
| Risotto mit Erbsen | 2 | [Risotto (2553258042).jpg](https://commons.wikimedia.org/wiki/File:Risotto_(2553258042).jpg) | tannaz from los angeles | CC BY-SA 2.0 |
| Spaghetti Bolognese | 1 | [Chopped Onions.JPG](https://commons.wikimedia.org/wiki/File:Chopped_Onions.JPG) | DrCruse | CC BY-SA 3.0 |
| Spaghetti Bolognese | 2 | [Cooking oturtma.jpg](https://commons.wikimedia.org/wiki/File:Cooking_oturtma.jpg) | E4024 | CC BY-SA 4.0 |
| Spaghetti Bolognese | 3 | [Bolognese pot.jpg](https://commons.wikimedia.org/wiki/File:Bolognese_pot.jpg) | Katrin Morenz from Aachen, Deutschland | CC BY-SA 2.0 |
| Tomatensuppe | 2 | [Immersion blender used to puree applesauce.jpg](https://commons.wikimedia.org/wiki/File:Immersion_blender_used_to_puree_applesauce.jpg) | Nutrition, Food Safety & Health | CC0 |
| Zucchini-Frittata | 1 | [Hobak-jeon.jpg](https://commons.wikimedia.org/wiki/File:Hobak-jeon.jpg) | hyun chun kim | CC0 |

## Vierpersonenhaushalt (2026-12-09)

Fotos für einen vollständigen Testhaushalt auf einer Instanz: verpackte
Ware mit dem Vorderseitenfoto von Open Food Facts (Quelle `off`, wie
beim Scannen), lose Ware und Thekenware mit einem Foto aus Wikimedia
Commons (500-px-Vorschau, Quelle `eigen`), Rezeptfotos als
1280-px-Vorschau.

### Fotos für lose Ware und Thekenware

| Artikel | Datei | Urheber | Lizenz |
|---|---|---|---|
| Äpfel | [Red apples in a silver bowl.jpg](https://commons.wikimedia.org/wiki/File:Red_apples_in_a_silver_bowl.jpg) | George E. Koronaios | CC BY-SA 4.0 |
| Bananen | [Bunch of bananas on sale.jpg](https://commons.wikimedia.org/wiki/File:Bunch_of_bananas_on_sale.jpg) | Wilfredo Rodríguez (Wilfredor) | CC0 |
| Zitronen | [Lemon - whole and split.jpg](https://commons.wikimedia.org/wiki/File:Lemon_-_whole_and_split.jpg) | Ivar Leidus | CC BY-SA 4.0 |
| Zwiebeln | [Yellow onions vegetables.jpg](https://commons.wikimedia.org/wiki/File:Yellow_onions_vegetables.jpg) | Jon Sullivan | Public domain |
| Knoblauch | [Garlic bulbs and cloves.jpg](https://commons.wikimedia.org/wiki/File:Garlic_bulbs_and_cloves.jpg) | Ivar Leidus | CC BY-SA 4.0 |
| Ingwer | [Ginger Root (Zingiber officinale).jpg](https://commons.wikimedia.org/wiki/File:Ginger_Root_(Zingiber_officinale).jpg) | Rubel Das | CC0 |
| Zucchini | [Zucchini in basket 2021 G1.jpg](https://commons.wikimedia.org/wiki/File:Zucchini_in_basket_2021_G1.jpg) | George Chernilevsky | CC BY-SA 4.0 |
| Gurke | [Cucumber from Denmark.jpg](https://commons.wikimedia.org/wiki/File:Cucumber_from_Denmark.jpg) | WiseMan42 | CC0 |
| Brokkoli | [Good broccoli Deal!.jpg](https://commons.wikimedia.org/wiki/File:Good_broccoli_Deal!.jpg) | Renee Comet (Photographer) | Public domain |
| Lauch | [Leek on white background - 0947.jpg](https://commons.wikimedia.org/wiki/File:Leek_on_white_background_-_0947.jpg) | Amada44 | CC BY-SA 4.0 |
| Kopfsalat | [Butterhead lettuce.jpg](https://commons.wikimedia.org/wiki/File:Butterhead_lettuce.jpg) | CNEcija12345 | CC BY-SA 4.0 |
| Hokkaido-Kürbis | [Pumpkin hokaido still life.jpg](https://commons.wikimedia.org/wiki/File:Pumpkin_hokaido_still_life.jpg) | unbekannt | Public domain |
| Suppengrün | [Włoszczyzna.jpg](https://commons.wikimedia.org/wiki/File:W%C5%82oszczyzna.jpg) | Kpalion | CC BY-SA 4.0 |
| Brot | [Roggenbrot-Laib Loaf-rye-bread.JPG](https://commons.wikimedia.org/wiki/File:Roggenbrot-Laib_Loaf-rye-bread.JPG) | Dirk Schneider (ds-foto) | CC BY-SA 3.0 |
| Eier | [6-Pack-Chicken-Eggs.jpg](https://commons.wikimedia.org/wiki/File:6-Pack-Chicken-Eggs.jpg) | Evan-Amos | Public domain |
| Rinderrouladen | [Rinderroulade-zutaten-02.JPG](https://commons.wikimedia.org/wiki/File:Rinderroulade-zutaten-02.JPG) | Tamorlan | CC BY-SA 2.5 |

### Rezeptfotos

| Rezept | Wofür | Datei | Urheber | Lizenz |
|---|---|---|---|---|
| Carbonara | Titelbild | [Spaghetti alla Carbonara.jpg](https://commons.wikimedia.org/wiki/File:Spaghetti_alla_Carbonara.jpg) | Mattes Boch (Mboch on English Wikipedia) | Public domain |
| Kartoffelsuppe | Titelbild | [Kartoffelsuppe mit Bockwurst-8636.jpg](https://commons.wikimedia.org/wiki/File:Kartoffelsuppe_mit_Bockwurst-8636.jpg) | Raimond Spekking | CC BY-SA 4.0 |
| Linseneintopf | Titelbild | [Linseneintopf.jpg](https://commons.wikimedia.org/wiki/File:Linseneintopf.jpg) | Matthias Lipinski | CC0 |
| Frikadellen mit Kartoffelpüree | Titelbild | [020230716 Frikadelle mit Gemüse und Kartoffeln.jpg](https://commons.wikimedia.org/wiki/File:020230716_Frikadelle_mit_Gem%C3%BCse_und_Kartoffeln.jpg) | Silar | CC BY-SA 4.0 |
| Frikadellen mit Kartoffelpüree | Schritt 5 | [MashedPotatoes.jpg](https://commons.wikimedia.org/wiki/File:MashedPotatoes.jpg) | Renee Comet (photographer) | Public domain |
| Frikadellen mit Kartoffelpüree | Schritt 6 | [Gebratene Buletten.jpg](https://commons.wikimedia.org/wiki/File:Gebratene_Buletten.jpg) | Genussverbreiter | CC BY-SA 4.0 |
| Käsespätzle mit Röstzwiebeln | Titelbild | [Käsespätzle Wurstküche Tübingen.jpg](https://commons.wikimedia.org/wiki/File:K%C3%A4sesp%C3%A4tzle_Wurstk%C3%BCche_T%C3%BCbingen.jpg) | Dktue | CC0 |
| Käsespätzle mit Röstzwiebeln | Schritt 4 | [2005-07-31 Kässpätzle Zubereitung.jpg](https://commons.wikimedia.org/wiki/File:2005-07-31_K%C3%A4ssp%C3%A4tzle_Zubereitung.jpg) | Stefan-Xp | CC BY-SA 3.0 |
| Pizza vom Blech | Titelbild | [Whole wheat pizza - September 2013 07.jpg](https://commons.wikimedia.org/wiki/File:Whole_wheat_pizza_-_September_2013_07.jpg) | Wheeler Cowperthwaite | CC BY 2.0 |
| Pizza vom Blech | Schritt 6 | [Tony rolling dough.JPG](https://commons.wikimedia.org/wiki/File:Tony_rolling_dough.JPG) | Stevemconst61 | Public domain |
| Hühnerfrikassee mit Reis | Titelbild | [Hühnerfrikassee mit Reis.jpg](https://commons.wikimedia.org/wiki/File:H%C3%BChnerfrikassee_mit_Reis.jpg) | Burkhard Mücke | CC BY-SA 4.0 |
| Rindergulasch mit Spätzle | Titelbild | [020230805 125640 goulash with spaetzle.jpg](https://commons.wikimedia.org/wiki/File:020230805_125640_goulash_with_spaetzle.jpg) | Silar | CC BY-SA 4.0 |
| Rindergulasch mit Spätzle | Schritt 3 | [Goulash step 2.jpg](https://commons.wikimedia.org/wiki/File:Goulash_step_2.jpg) | gran | CC BY 3.0 |
| Kaiserschmarrn mit Apfelmus | Titelbild | [Kaiserschmarrn, Munich.jpg](https://commons.wikimedia.org/wiki/File:Kaiserschmarrn,_Munich.jpg) | Gerda Arendt | CC0 |
| Kaiserschmarrn mit Apfelmus | Schritt 6 | [Kaiserschmarrn karamellisiert.jpg](https://commons.wikimedia.org/wiki/File:Kaiserschmarrn_karamellisiert.jpg) | Viennpixelart | CC BY-SA 4.0 |
| Gefüllte Paprika | Titelbild | [Stuffed peppers (15441051855).jpg](https://commons.wikimedia.org/wiki/File:Stuffed_peppers_(15441051855).jpg) | jeffreyw | CC BY 2.0 |
| Gefüllte Paprika | Schritt 4 | [Gefüllte Paprika im Bräter 2026.jpg](https://commons.wikimedia.org/wiki/File:Gef%C3%BCllte_Paprika_im_Br%C3%A4ter_2026.jpg) | Alice Wiegand | CC BY-SA 4.0 |
| Kürbissuppe | Titelbild | [Soup made of pumpkin.jpg](https://commons.wikimedia.org/wiki/File:Soup_made_of_pumpkin.jpg) | Bigvai Muhoti | CC BY-SA 4.0 |
| Kürbissuppe | Schritt 1 | [Pumpkin soup preparation.jpg](https://commons.wikimedia.org/wiki/File:Pumpkin_soup_preparation.jpg) | MOs810 | CC BY-SA 4.0 |
| Rinderrouladen mit Rotkohl und Knödeln | Titelbild | [Rinderroulade mit Blaukraut und Kloß in Erfurt.JPG](https://commons.wikimedia.org/wiki/File:Rinderroulade_mit_Blaukraut_und_Klo%C3%9F_in_Erfurt.JPG) | Dr. Bernd Gross | CC BY-SA 4.0 |
| Rinderrouladen mit Rotkohl und Knödeln | Schritt 3 | [Rinderroulade-zutaten-02.JPG](https://commons.wikimedia.org/wiki/File:Rinderroulade-zutaten-02.JPG) | Tamorlan | CC BY-SA 2.5 |
