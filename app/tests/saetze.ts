/**
 * Alltägliche Rezeptsätze und was danach an den Zutatzeilen steht (2026-12-27),
 * von mehreren Prüfern geschrieben, die die Regel nicht kannten. Jede Zeile:
 * Zutaten am Schritt | Satz vorher | Satz danach | Soll. „?“ heißt: Die Zeilen
 * bleiben, wie sie sind, und die Menge bleibt im Satz.
 */
export const SAETZE = `
500 g Mehl |  | 500 g Mehl sieben | 500 g Mehl
500 g Mehl |  | 600 g Mehl sieben | 600 g Mehl
500 g Mehl |  | 0,5 kg Mehl sieben | 500 g Mehl
500 g Mehl |  | 250 g Mehl sieben, 250 g Mehl unterkneten | 500 g Mehl
500 g Mehl |  | 200 g Mehl mit dem Wasser verrühren, das restliche Mehl unterkneten | 500 g Mehl
500 g Mehl |  | 300 g Mehl mit dem Wasser verrühren, das restliche Mehl unterkneten | 500 g Mehl
500 g Mehl |  | 50 g Mehl anrühren, dann 400 g Mehl dazugeben | 450 g Mehl
500 g Mehl |  | 200 g Mehl sieben | 200 g Mehl
200 g Zucker |  | 50 g Zucker mit dem Eiweiß schlagen, 100 g Zucker mit dem Eigelb | 150 g Zucker
200 g Zucker |  | 100 g Zucker mit dem Eigelb schlagen, 50 g Zucker mit dem Eiweiß | 150 g Zucker
250 g Butter |  | 100 g Butter schmelzen, 100 g Butter kalt unterheben | 200 g Butter
250 g Butter |  | 50 g Butter schmelzen, 150 g Butter kalt unterheben | 200 g Butter
1 l Milch |  | 200 ml Milch mit der Stärke verrühren, 700 ml Milch aufkochen | 900 ml Milch
1 l Milch |  | 100 ml Milch mit dem Puddingpulver verrühren, restliche Milch aufkochen | 1 l Milch
1 l Milch |  | 400 ml Milch aufkochen | 400 ml Milch
1 l Milch |  | 500 ml Milch aufkochen | 500 ml Milch
4 Stück Eier |  | 1 Eier trennen, 2 Eier dazu | 3 Stück Eier
3 Stück Eier |  | 3 Eier verquirlen | 3 Stück Eier
3 · Eier |  | 4 Eier verquirlen | 4 · Eier
– · Salz |  | 1 TL Salz ins Wasser geben, 1 Prise Salz darüber | 1 TL Salz + 1 Prise Salz
200 g Butter + 1 EL Butter |  | 200 g Butter schmelzen, mit 1 EL Butter die Form fetten | 200 g Butter + 1 EL Butter
200 g Butter + 1 EL Butter |  | 250 g Butter schmelzen, mit 1 EL Butter die Form fetten | 250 g Butter + 1 EL Butter
200 g Butter + 1 EL Butter |  | 250 g Butter schmelzen, mit 2 EL Butter die Form fetten | 250 g Butter + 2 EL Butter
200 g Butter + 1 EL Butter |  | Mit 2 EL Butter die Form fetten, 200 g Butter schmelzen | 200 g Butter + 2 EL Butter
100 g Zucker + 50 g Zucker |  | 100 g Zucker schlagen, 60 g Zucker darüberstreuen | 100 g Zucker + 60 g Zucker
100 g Zucker + 50 g Zucker |  | 120 g Zucker schlagen, 50 g Zucker darüberstreuen | 120 g Zucker + 50 g Zucker
100 g Zucker + 50 g Zucker |  | 120 g Zucker schlagen, 60 g Zucker darüberstreuen | 120 g Zucker + 60 g Zucker
500 g Mehl + 2 EL Mehl |  | 550 g Mehl sieben, 2 EL Mehl für die Fläche | 550 g Mehl + 2 EL Mehl
1 Würfel Hefe |  | 1/2 Würfel Hefe auflösen | 0.5 Würfel Hefe
2 Dose Tomaten |  | 2 Dosen Tomaten 20 Minuten köcheln | 2 Dose Tomaten
500 g Mehl | Teig kneten. | Teig kneten und mit 50 g Mehl bestäuben. | 550 g Mehl
500 g Mehl | Teig kneten. | Teig kneten. Mit 50 g Mehl bestäuben. | 550 g Mehl
500 g Mehl | Teig kneten | Teig 5 Minuten kneten, noch 50 g Mehl dazu | 550 g Mehl
500 g Mehl | Teig kneten. | Teig gut durchkneten und mit 50 g Mehl bestäuben. | 550 g Mehl
500 g Mehl | Teig kneten. | 50 g Mehl auf die Fläche geben, Teig kneten. | 550 g Mehl
500 g Mehl | Alles verrühren. | 500 g Mehl und 1 Ei verrühren. | 500 g Mehl + 1 · Ei
500 g Mehl | Alles kneten. | Alles kneten, dabei 300 g Mehl einarbeiten. | 800 g Mehl
500 g Mehl | Teig kneten. | Teig mit 500 g Mehl kneten. | 500 g Mehl
500 g Mehl | Teig kneten. | Teig kneten, dazu 500 g Mehl nehmen. | 500 g Mehl
500 g Mehl | Mehl sieben. | 600 g Mehl sieben. | 600 g Mehl
500 g Mehl | Mehl sieben. | Mehl sieben und mit 50 g Mehl bestäuben. | 550 g Mehl
500 g Mehl | Mehl sieben. | 500 g Mehl sieben und mit 50 g Mehl bestäuben. | 550 g Mehl
500 g Mehl | Mehl sieben. | 50 g Mehl abnehmen, übriges Mehl sieben. | 500 g Mehl
500 g Mehl | Mehl und Zucker mischen. | 400 g Mehl und Zucker mischen. | 400 g Mehl
1 l Milch | Milch aufkochen. | 500 ml Milch aufkochen. | 500 ml Milch
1 l Milch | Milch aufkochen. | Milch aufkochen, 200 ml Milch zurückbehalten. | 1 l Milch
200 g Butter + 1 EL Butter | Butter schmelzen. | Butter schmelzen, 1 EL Butter in die Form. | 200 g Butter + 1 EL Butter
200 g Butter + 1 EL Butter | Butter schmelzen. | 250 g Butter schmelzen. | 250 g Butter + 1 EL Butter
 |  | 500 g Mehl sieben und mit 50 g Mehl bestäuben. | 550 g Mehl
 |  | 3 Eier, 200 g Zucker und 1 Prise Salz verrühren | 3 · Eier + 200 g Zucker + 1 Prise Salz
 |  | 1 l Milch aufkochen, 200 ml Milch dazu | 1 l Milch + 200 ml Milch
200 g Zucker |  | 150 g Zucker karamellisieren, den Rest Zucker unterrühren | 200 g Zucker
400 ml Sahne |  | 200 ml Sahne steif schlagen, die restliche Sahne erhitzen | 400 ml Sahne
400 ml Sahne |  | 200 ml Sahne steif schlagen und 200 ml Sahne erhitzen | 400 ml Sahne
125 g Butter |  | 100 g weiche Butter schaumig rühren | 100 g Butter
4 · Eier |  | 2 Eier trennen, die übrigen Eier verquirlen | 4 · Eier
4 · Eier |  | 3 Eier verquirlen, 1 Ei zum Bestreichen zurückbehalten | 4 · Eier
2 · Zwiebeln |  | 1 Zwiebel würfeln | 1 · Zwiebeln
– · Salz |  | 1 TL Salz und Pfeffer dazugeben | 1 TL Salz
2 EL Öl |  | 2 EL Öl erhitzen, darin die Zwiebeln anbraten, 1 EL Öl dazugeben | 3 EL Öl
3 EL Öl |  | 2 EL Öl erhitzen, darin die Zwiebeln anbraten, 1 EL Öl dazugeben | 3 EL Öl
200 g Käse |  | 150 g Käse unterheben, mit dem restlichen Käse bestreuen | 200 g Käse
200 g Käse |  | 150 g Käse unterheben, mit 50 g Käse bestreuen | 200 g Käse
200 g Käse |  | 150 g Käse unterheben, mit 100 g Käse bestreuen | 250 g Käse
500 ml Milch |  | 6 EL Milch mit dem Puddingpulver verrühren, übrige Milch aufkochen | 500 ml Milch
500 ml Milch |  | Milch aufkochen, vorher 6 EL Milch abnehmen und mit dem Puddingpulver verrühren | 500 ml Milch
500 ml Milch |  | Von der Milch 6 EL Milch abnehmen, den Rest aufkochen | 500 ml Milch
500 g Mehl |  | Mehl in eine Schüssel sieben, 100 g Mehl für später beiseitestellen | 500 g Mehl
500 g Mehl |  | 450 g Mehl sieben, den Rest zum Ausrollen nehmen | 500 g Mehl
500 g Mehl |  | Mehl sieben | 500 g Mehl
500 g Mehl |  | Mehl sieben und mit 50 g Mehl bestäuben | 550 g Mehl
500 g Mehl |  | Die Hälfte vom Mehl sieben, 250 g Mehl unterheben | 500 g Mehl
500 g Mehl |  | 3/4 vom Mehl sieben | 500 g Mehl
300 g Reis |  | 2 Tassen Reis waschen | 2 Tasse Reis
– · Wasser |  | 1 l Wasser aufkochen, 200 ml Wasser dazu | 1.2 l Wasser
250 g Butter + – · Butter |  | 250 g Butter schaumig rühren, Form mit Butter fetten | 250 g Butter + – · Butter
– · Butter + 250 g Butter |  | 250 g Butter schaumig rühren, Form mit Butter fetten | – · Butter + 250 g Butter
250 g Butter + – · Butter |  | 200 g Butter schaumig rühren, Form mit Butter fetten | 200 g Butter + – · Butter
– · Butter + 250 g Butter |  | 200 g Butter schaumig rühren, Form mit Butter fetten | – · Butter + 200 g Butter
250 g Butter + – · Butter |  | Form mit Butter fetten, 200 g Butter schaumig rühren | – · Butter + 200 g Butter
250 g Butter |  | Form mit Butter fetten, 200 g Butter schaumig rühren | 200 g Butter
250 g Butter |  | 200 g Butter schaumig rühren, Form mit Butter fetten | 200 g Butter
250 g Butter |  | 250 g Butter schaumig rühren, Form mit Butter fetten | 250 g Butter
500 g Mehl |  | 400 g Mehl sieben, Arbeitsfläche mit Mehl bestäuben | 400 g Mehl
500 g Mehl |  | Arbeitsfläche mit Mehl bestäuben, 400 g Mehl sieben | 400 g Mehl
500 g Mehl |  | 500 g Mehl sieben, Mehl und Salz mischen | 500 g Mehl
500 g Mehl |  | 400 g Mehl sieben, Mehl und Salz mischen | 400 g Mehl
500 g Mehl |  | 600 g Mehl sieben. Mehl mit der Hefe mischen. | 600 g Mehl
1 Dose Tomaten |  | 2 Dosen Tomaten dazugeben, Tomaten zerdrücken | 2 Dose Tomaten
800 g Tomaten |  | 2 Dosen Tomaten dazugeben | 2 Dose Tomaten
500 g Hackfleisch |  | 400 g Hackfleisch anbraten, Hackfleisch würzen | 400 g Hackfleisch
500 g Hackfleisch |  | 750 g Hackfleisch anbraten, Hackfleisch würzen | 750 g Hackfleisch
 |  | 500 g Hackfleisch anbraten, Hackfleisch würzen | 500 g Hackfleisch
 |  | 200 g Mehl verrühren, das restliche Mehl unterkneten | 200 g Mehl
 |  | 1 l Milch aufkochen, 3 EL Milch abnehmen | 1 l Milch
 |  | 2 Eier und 1 Eigelb verquirlen | 2 · Eier + 1 · Eigelb
 |  | 3 EL Öl erhitzen, 500 g Hackfleisch darin anbraten, 2 EL Tomatenmark dazu | 3 EL Öl + 500 g Hackfleisch + 2 EL Tomatenmark
1 l Milch | Milch erwärmen. | Milch erwärmen, 100 ml Milch mit Hefe verrühren. | ?
1 l Milch | Milch erwärmen. | 1,5 l Milch erwärmen. | 1.5 l Milch
3 · Eier | Eier schlagen. | 4 Eier schlagen. | 4 · Eier
3 · Eier | Eier schlagen. | 4 Eier mit Zucker schlagen, Eier unterheben. | 4 · Eier
100 g Zucker | Zucker und Eier schlagen. | 120 g Zucker und Eier schlagen, Zucker soll sich lösen. | 120 g Zucker
250 g Butter | Butter schmelzen. | 200 g Butter schmelzen, Form mit Butter fetten. | 200 g Butter
250 g Butter | Butter schmelzen. | Form mit Butter fetten, 200 g Butter schmelzen. | 200 g Butter
500 g Mehl | Alles verkneten. | 450 g Mehl mit dem Wasser verkneten. | 450 g Mehl
500 g Mehl | Alles verkneten. | 100 g Mehl mit dem Wasser verkneten, das restliche Mehl dazu. | 500 g Mehl
500 g Mehl | Alles verkneten. | 600 g Mehl sieben, Mehl mit Wasser verkneten. | 600 g Mehl
500 g Mehl | Alles verkneten. | 400 g Mehl sieben, Mehl mit Wasser verkneten. | 400 g Mehl
500 g Mehl | Teig ruhen lassen. | Teig ruhen lassen. Mit 2 EL Mehl bestäuben. | 500 g Mehl + 2 EL Mehl
500 g Mehl | Teig ruhen lassen. | Arbeitsfläche mit 2 EL Mehl bestäuben. Teig ruhen lassen. | 500 g Mehl + 2 EL Mehl
100 g Parmesan | Parmesan unterrühren. | 50 g Parmesan unterrühren, restlichen Parmesan darüberstreuen. | 100 g Parmesan
100 g Parmesan | Parmesan unterrühren. | Parmesan unterrühren, 20 g Parmesan darüberstreuen. | 120 g Parmesan
100 g Zucker + 50 g Zucker | Zucker schlagen und mit Zucker bestreuen | 120 g Zucker schlagen und mit Zucker bestreuen | 120 g Zucker + 50 g Zucker
100 g Zucker + 50 g Zucker | Zucker schlagen und mit Zucker bestreuen | Zucker schlagen und mit 60 g Zucker bestreuen | 100 g Zucker + 60 g Zucker
100 g Zucker + 1 EL Zucker | Zucker schlagen und mit Zucker bestreuen | 120 g Zucker schlagen und mit Zucker bestreuen | 120 g Zucker + 1 EL Zucker
100 g Zucker + 1 EL Zucker | Zucker schlagen und mit Zucker bestreuen | 120 g Zucker schlagen und mit 2 EL Zucker bestreuen | 120 g Zucker + 2 EL Zucker
100 g Zucker + 1 EL Zucker |  | 1 EL Zucker mit der Hefe verrühren, 120 g Zucker mit der Butter schlagen | 120 g Zucker + 1 EL Zucker
1 TL Salz + – · Salz |  | 1 TL Salz in den Teig, mit Salz bestreuen | 1 TL Salz + – · Salz
1 TL Salz + – · Salz |  | 2 TL Salz in den Teig, mit Salz bestreuen | 2 TL Salz + – · Salz
250 g rote Linsen |  | 200 g rote Linsen waschen | 200 g rote Linsen
2 EL Zitronensaft |  | 1 EL Zitronensaft unterrühren, mit Zitronensaft abschmecken | 1 EL Zitronensaft
2 EL Zitronensaft |  | 2 EL Zitronensaft unterrühren, mit Zitronensaft abschmecken | 2 EL Zitronensaft
1 l Brühe |  | 750 ml Brühe angießen, nach und nach die restliche Brühe dazugeben | 1 l Brühe
1 l Brühe |  | 750 ml Brühe angießen, bei Bedarf mehr Brühe dazugeben | 750 ml Brühe
1 l Brühe |  | 750 ml Brühe angießen, bei Bedarf noch 250 ml Brühe dazugeben | 1 l Brühe
1 kg Kartoffeln |  | 800 g Kartoffeln schälen, Kartoffeln in Salzwasser kochen | 800 g Kartoffeln
1 kg Kartoffeln |  | 1 kg Kartoffeln schälen, Kartoffeln in Salzwasser kochen, Kartoffeln abgießen | 1 kg Kartoffeln
1 kg Kartoffeln |  | 1,2 kg Kartoffeln schälen, Kartoffeln in Salzwasser kochen, Kartoffeln abgießen | 1.2 kg Kartoffeln
500 g Nudeln |  | 400 g Nudeln kochen. Nudeln abgießen. | 400 g Nudeln
500 g Nudeln | Nudeln kochen. | 400 g Nudeln kochen. Nudeln abgießen. | 400 g Nudeln
500 g Nudeln | Nudeln kochen. Nudeln abgießen. | 400 g Nudeln kochen. Nudeln abgießen. | 400 g Nudeln
500 g Nudeln | Nudeln kochen. Nudeln abgießen. | 400 g Nudeln kochen und abgießen. | 400 g Nudeln
500 g Nudeln |  | 500 g Nudeln in Salzwasser kochen. Die Nudeln abgießen. | 500 g Nudeln
2 · Zwiebeln |  | 2 Zwiebeln schälen, Zwiebeln fein würfeln | 2 · Zwiebeln
3 · Eier |  | 3 Eier trennen, die Eier kalt stellen | 3 · Eier
250 g Reis |  | 250 g Reis waschen und den Reis in 500 ml Wasser garen | 250 g Reis + 500 ml Wasser
100 g Butter + 300 g Mehl |  | 100 g Butter schmelzen, 300 g Mehl mit der Butter verkneten | 100 g Butter + 300 g Mehl
1 Würfel Hefe |  | 1 Würfel Hefe in der Milch auflösen, bis die Hefe schäumt | 1 Würfel Hefe
1 kg Hähnchen | Alles anbraten. | 1 kg Hähnchen anbraten, bis das Hähnchen braun ist. | 1 kg Hähnchen
300 g Linsen | Kochen. | 300 g Linsen waschen und die Linsen 20 Minuten kochen. | 300 g Linsen
500 ml Milch |  | Die Milch erwärmen: 500 ml Milch genügen | 500 ml Milch
500 g Spinat |  | 500 g Spinat waschen, Spinat gut ausdrücken, Spinat hacken | 500 g Spinat
– · Spinat |  | 500 g Spinat waschen, Spinat gut ausdrücken | 500 g Spinat
500 g Mehl + 1 Würfel Hefe |  | 500 g Mehl in eine Schüssel geben, eine Mulde drücken und 1 Würfel Hefe hineinbröckeln. | 500 g Mehl + 1 Würfel Hefe
500 g Mehl |  | 500 g Mehl mit 1 TL Salz mischen, eine Mulde in das Mehl drücken | 500 g Mehl + 1 TL Salz
300 ml Milch |  | Milch erwärmen, Hefe in 3 EL Milch auflösen | 300 ml Milch oder 300 ml Milch + 3 EL Milch
80 g Zucker |  | 1 EL Zucker mit der Hefe verrühren, restlichen Zucker zum Mehl geben | 80 g Zucker
1 · Ei |  | 1 Ei verquirlen, den Zopf mit dem Ei bestreichen | 1 · Ei
2 · Eier |  | 1 Ei unter den Teig kneten, das zweite Ei verquirlen und den Zopf damit bestreichen | 2 · Eier
2 · Eier |  | 1 Ei unter den Teig kneten, mit dem anderen Ei bestreichen | 2 · Eier
100 g Butter |  | 80 g Butter in Flöckchen zugeben, mit der restlichen Butter die Form einfetten | 100 g Butter
100 g Butter |  | Teig mit 80 g Butter verkneten, übrige 20 g Butter schmelzen | 100 g Butter
500 g Mehl |  | Mehl mit Hefe mischen, nach und nach 250 ml Wasser dazugeben | 500 g Mehl + 250 ml Wasser
500 g Mehl + 50 g Mehl |  | 500 g Mehl verkneten, die Fläche mit Mehl bestäuben | 500 g Mehl + 50 g Mehl
40 g Butter + 40 g Mehl + 500 ml Milch |  | 40 g Butter zerlassen, 40 g Mehl darin anschwitzen und mit 500 ml Milch ablöschen | 40 g Butter + 40 g Mehl + 500 ml Milch
40 g Butter + 40 g Mehl |  | Aus 50 g Butter und 50 g Mehl eine Mehlschwitze rühren | 50 g Butter + 50 g Mehl
200 ml Sahne |  | Mit 100 ml Sahne ablöschen, einkochen lassen, nochmals 100 ml Sahne angießen | 200 ml Sahne
200 ml Sahne |  | Mit 150 ml Sahne ablöschen, einkochen lassen, nochmals 100 ml Sahne angießen | 250 ml Sahne
1 · Zwiebel + 2 Zehe Knoblauch |  | 1 Zwiebel und 2 Zehen Knoblauch fein hacken | 1 · Zwiebel + 2 Zehe Knoblauch
2 · rote Zwiebeln |  | 1 rote Zwiebel würfeln | 1 · rote Zwiebeln
2 EL Tomatenmark |  | 3 EL Tomatenmark anrösten, mit 100 ml Rotwein ablöschen, nochmals 100 ml Rotwein dazu | 3 EL Tomatenmark + 200 ml Rotwein
400 ml Brühe |  | Mit etwas Brühe ablöschen, dann 400 ml Brühe angießen | 400 ml Brühe
400 ml Brühe |  | Mit einem Schuss Brühe ablöschen, restliche Brühe angießen | 400 ml Brühe
400 ml Brühe |  | Mit 100 ml Brühe ablöschen. Sobald die Brühe verkocht ist, restliche Brühe angießen. | 400 ml Brühe
400 ml Brühe |  | Mit 100 ml Brühe ablöschen. Sobald die Brühe verkocht ist, weitere 300 ml Brühe angießen. | 400 ml Brühe
400 ml Brühe |  | Mit 100 ml Brühe ablöschen, nach 10 Minuten die übrigen 300 ml Brühe angießen | 400 ml Brühe
200 g Käse |  | 200 g Käse reiben. Die Hälfte vom Käse unterheben, den restlichen Käse darüberstreuen. | 200 g Käse
200 g Käse |  | 100 g Käse reiben und die Hälfte davon unterheben | 100 g Käse
200 g Käse |  | Die Hälfte des Käses in die Soße rühren, 100 g Käse darüberstreuen | 200 g Käse
1 kg Kartoffeln |  | 1,5 kg Kartoffeln schälen, die Hälfte der Kartoffeln in die Form schichten | 1.5 kg Kartoffeln
1 kg Kartoffeln |  | 800 g Kartoffeln schälen und in Scheiben schneiden, die Hälfte der Kartoffeln in die Form schichten | 800 g Kartoffeln
250 g Nudeln |  | 200 g Nudeln kochen, ein Viertel der Nudeln beiseitestellen | 200 g Nudeln
500 g Hackfleisch |  | 400 g Hackfleisch anbraten, einen Teil vom Hackfleisch in die Form geben | 400 g Hackfleisch
3 Dose Tomaten |  | 2 Dosen Tomaten dazugeben und einkochen lassen | 2 Dose Tomaten
250 g Mozzarella |  | 200 g Mozzarella würfeln, den Rest vom Mozzarella in Scheiben schneiden | 250 g Mozzarella
1 · Zucchini + 1 · Paprika |  | 2 Zucchini und 1 Paprika würfeln | 2 · Zucchini + 1 · Paprika
4 · Eier + 200 ml Milch |  | 3 Eier mit 200 ml Milch verquirlen und über den Auflauf gießen | 3 · Eier + 200 ml Milch
2 EL Semmelbrösel |  | Form fetten und mit 2 EL Semmelbröseln ausstreuen | 2 EL Semmelbrösel
4 · Eier |  | Quark mit 4 Eiern verquirlen | 4 · Eier
4 · Äpfel |  | Aus 4 Äpfeln Mus kochen | 4 · Äpfel
200 g Zucker + 4 · Eier + 1 Prise Salz |  | 4 Eier trennen. Eiweiß mit 1 Prise Salz steif schlagen, dabei 50 g Zucker einrieseln lassen. Eigelb mit dem restlichen Zucker cremig rühren. | 200 g Zucker + 4 · Eier + 1 Prise Salz
200 g Zucker + 4 · Eier |  | 4 Eier trennen. Eiweiß mit 50 g Zucker steif schlagen. Eigelb mit 150 g Zucker cremig rühren. | 200 g Zucker + 4 · Eier
200 g Butter |  | 180 g Butter mit dem Zucker schaumig rühren, eine Springform mit etwas Butter fetten | 180 g Butter
200 g Butter |  | Springform mit 1 EL Butter fetten, restliche Butter schmelzen | 200 g Butter
200 g Butter |  | 1 EL Butter für die Form beiseitestellen, Butter schmelzen | 200 g Butter
250 g Quark |  | 250 g Quark glatt rühren, den Quark unter die Sahne heben | 250 g Quark
300 g Mehl + 1 Packung Backpulver |  | 300 g Mehl mit 1 Päckchen Backpulver mischen, das Mehl abwechselnd mit der Milch unterrühren | 300 g Mehl + 1 Packung Backpulver
150 g Zucker |  | Äpfel mit 2 EL Zucker bestreuen, Eier mit dem übrigen Zucker schlagen | 150 g Zucker
3 EL Zucker |  | Äpfel mit Zucker bestreuen, 100 g Zucker mit der Butter rühren | ?
200 g Schokolade |  | 200 g Schokolade hacken, 50 g davon beiseitelegen | 200 g Schokolade
200 g Schokolade |  | 200 g Schokolade hacken, davon 50 g Schokolade beiseitelegen | 200 g Schokolade
1 l Brühe |  | 1 l Brühe aufkochen, Gemüse in die Brühe geben, nach 10 Minuten 200 ml Brühe abschöpfen | 1 l Brühe
1 Bund Petersilie |  | 1/2 Bund Petersilie hacken, restliche Petersilie zum Garnieren verwenden | 1 Bund Petersilie
1 Bund Petersilie |  | 1 Bund Petersilie hacken, Petersilie unterrühren | 1 Bund Petersilie
500 g Linsen |  | 300 g Linsen waschen. Linsen mit 1 l Wasser aufsetzen und die Linsen 40 Minuten garen. | 300 g Linsen + 1 l Wasser
3 · Möhren + 2 Stange Lauch |  | 4 Möhren und 1 Stange Lauch in Scheiben schneiden | 4 · Möhren + 1 Stange Lauch
5 · Kartoffeln |  | 1 Kartoffel reiben, restliche Kartoffeln würfeln | 5 · Kartoffeln
200 g Crème fraîche |  | 200 g Crème fraîche unterrühren, nicht mehr kochen | 200 g Crème fraîche
4 EL Olivenöl |  | 3 EL Olivenöl mit 1 EL Essig verrühren, 1 EL Olivenöl zum Braten erhitzen | 4 EL Olivenöl + 1 EL Essig
2 EL Öl + 3 EL Öl |  | 2 EL Öl in der Pfanne erhitzen, aus 4 EL Öl und Essig ein Dressing rühren | 2 EL Öl + 4 EL Öl
2 EL Öl + 3 EL Öl |  | Öl in der Pfanne erhitzen, aus 4 EL Öl und Essig ein Dressing rühren | 2 EL Öl + 4 EL Öl
5 EL Olivenöl |  | Olivenöl, Zitronensaft und Honig verrühren, 2 EL Olivenöl zum Grillen aufheben | 5 EL Olivenöl
1 · Zitrone |  | Saft von 1 Zitrone mit 3 EL Olivenöl verrühren | 1 · Zitrone + 3 EL Olivenöl
1 · Zitrone |  | Saft von 1/2 Zitrone auspressen | 0.5 · Zitrone
4 · Steaks |  | 4 Steaks trocken tupfen, die Steaks von beiden Seiten 3 Minuten grillen | 4 · Steaks
4 · Steaks |  | Für 4 Personen 4 Steaks grillen | 4 · Steaks
750 ml Rotwein |  | 1 Flasche Rotwein erhitzen, Orangen in den Rotwein geben | 1 Flasche Rotwein
500 g Nudeln |  | Nudeln für 4 Personen in 3 l Wasser kochen | 500 g Nudeln + 3 l Wasser
500 g Mehl |  | Alles verkneten, bei 180 °C backen, vorher mit 2 EL Mehl bestäuben | 500 g Mehl + 2 EL Mehl
500 g Mehl |  | Alles zu einem Teig verkneten, die Fläche mit 50 g Mehl bestäuben | 550 g Mehl oder 500 g Mehl
4 · Paprika |  | Insgesamt 4 Paprika entkernen, 2 Paprika würfeln, 2 Paprika in Streifen schneiden | 4 · Paprika
4 · Paprika |  | 2 Paprika würfeln, 2 Paprika in Streifen schneiden | 4 · Paprika
600 g Möhren |  | Möhren schälen, 400 g Möhren reiben, den Rest in Stifte schneiden | 600 g Möhren
600 g Möhren |  | 400 g Möhren reiben, Rest in Stifte schneiden | 600 g Möhren
600 g Möhren |  | 400 g Möhren reiben, die übrigen in Stifte schneiden | 600 g Möhren
4 · Eier |  | 3 Eier trennen, das vierte Ei verquirlen | 4 · Eier
500 g Mehl |  | Zuerst 300 g Mehl unterrühren, danach das übrige Mehl von Hand einkneten | 500 g Mehl
500 g Mehl |  | 400 g Mehl mit den restlichen Zutaten verkneten | 400 g Mehl
500 g Mehl |  | 400 g Mehl sieben, den Rest der Zutaten unterrühren | 400 g Mehl
500 g Mehl + 100 g Zucker + 3 · Eier + 200 ml Milch |  | 400 g Mehl und 80 g Zucker mischen, den Rest nach und nach unterrühren | 400 g Mehl + 80 g Zucker + 3 · Eier + 200 ml Milch
100 g Zucker + 3 · Eier + 200 g Mehl |  | 80 g Zucker und die Eier schlagen, dann den Rest dazugeben | 80 g Zucker + 3 · Eier + 200 g Mehl
300 g Zucker + 500 ml Wasser |  | 100 ml Wasser mit 200 g Zucker karamellisieren, den Rest Wasser angießen | 200 g Zucker + 500 ml Wasser
2 Bund Schnittlauch |  | 1 Bund Schnittlauch fein schneiden, etwas Schnittlauch zum Garnieren aufheben | 1 Bund Schnittlauch
250 g Käse |  | 200 g Käse reiben, etwas Käse zum Bestreuen aufheben | 200 g Käse
300 g Himbeeren |  | 250 g Himbeeren auftauen, die Hälfte der Himbeeren pürieren | 250 g Himbeeren
500 g Quark |  | 400 g Quark mit Zucker verrühren, ein Drittel vom Quark abnehmen | 400 g Quark
1 kg Äpfel |  | 800 g Äpfel schälen, die Hälfte raspeln, den Rest in Spalten schneiden | 800 g Äpfel
4 · Eier |  | 3 Eier verquirlen, zwei Drittel davon unterrühren, mit dem Rest bestreichen | 3 · Eier
250 g Butter |  | 200 g Butter schmelzen, 2 EL davon beiseitestellen, den Rest mit dem Zucker verrühren | 200 g Butter
500 ml Brühe |  | 400 ml Brühe erhitzen, eine Kelle davon zum Reis geben, den Rest nach und nach angießen | 400 ml Brühe
100 g Butter |  | 50 g Butter in der Pfanne erhitzen, Zwiebeln in der übrigen Butter anbraten | 100 g Butter
1 kg Mehl |  | 500 g Mehl mit 250 ml Wasser verkneten, 500 g Mehl nach und nach dazugeben | 1 kg Mehl + 250 ml Wasser
0.5 l Milch |  | 250 ml Milch erwärmen, 250 ml Milch kalt mit der Stärke verrühren | 0.5 l Milch
– · Salz + – · Pfeffer |  | Mit 1 TL Salz und etwas Pfeffer würzen | 1 TL Salz + – · Pfeffer
– · Öl + 2 EL Öl |  | 3 EL Öl mit dem Essig verrühren, Öl in der Pfanne erhitzen | – · Öl + 3 EL Öl
– · Mehl |  | Fläche mit Mehl bestäuben, 500 g Mehl mit der Hefe verkneten | – · Mehl + 500 g Mehl oder 500 g Mehl
50 g Butter |  | 50 g Butter schmelzen, Butterkekse zerbröseln | 50 g Butter
2 · Eier |  | 2 Eier und 3 EL Eierlikör verrühren | 2 · Eier + 3 EL Eierlikör
100 g Zucker + 1 Packung Vanillezucker |  | 120 g Zucker und 1 Päckchen Vanillezucker mischen | 120 g Zucker + 1 Packung Vanillezucker
500 g Kartoffeln |  | Kartoffeln (800 g) schälen | ?
 |  | Für die Marinade: 4 EL Sojasoße, 2 EL Honig, 1 TL Ingwer | 4 EL Sojasoße + 2 EL Honig + 1 TL Ingwer
4 EL Sojasoße |  | Für die Marinade 5 EL Sojasoße, 2 EL Honig und 1 TL Ingwer verrühren. Fleisch in der Sojasoße wenden. | 5 EL Sojasoße + 2 EL Honig + 1 TL Ingwer
1 Dose Kidneybohnen |  | 1 Dose Kidneybohnen (400 g) abgießen und die Kidneybohnen spülen | 1 Dose Kidneybohnen
3 · Eier |  | 3 Eier (Größe M) verquirlen, Eier salzen | 3 · Eier
125 g Butter |  | 125 g weiche Butter mit dem Zucker cremig rühren, die Butter soll hell sein | 125 g Butter
125 g Butter |  | 150 g kalte Butter in Stückchen zugeben | 150 g Butter
125 g Butter + 1 EL Butter |  | 125 g weiche Butter cremig rühren, die Form mit Butter fetten | 125 g Butter + 1 EL Butter
250 ml Milch |  | 250 ml lauwarme Milch und Hefe verrühren, Milch zum Mehl gießen | 250 ml Milch
2 · Zwiebeln |  | 1 große Zwiebel halbieren, restliche Zwiebeln würfeln | 2 · Zwiebeln
200 g Mehl |  | 200 g gesiebtes Mehl unterheben | 200 g Mehl
200 g Zucker |  | Zucker karamellisieren, mit Sahne ablöschen, weitere 50 g Zucker einrühren | 250 g Zucker
200 g Zucker |  | Zucker karamellisieren, mit Sahne ablöschen, noch 200 g Zucker dazu | 400 g Zucker
1 l Orangensaft |  | 500 ml Orangensaft mit 1 l Mineralwasser mischen. Vor dem Servieren mit 500 ml Orangensaft auffüllen. | 1 l Orangensaft + 1 l Mineralwasser
2 · Zitronen |  | 1 Zitrone auspressen, 1 Zitrone in Scheiben schneiden | 2 · Zitronen
2 · Zitronen |  | 1 Zitrone auspressen, die andere Zitrone in Scheiben schneiden | 2 · Zitronen
2 · Zitronen |  | 1 Zitrone auspressen, die zweite in Scheiben schneiden | 2 · Zitronen
3 · Eier |  | Zwei Eier trennen, 1 Ei ganz lassen | 3 · Eier
2 EL Öl + 2 EL Öl |  | 2 EL Öl erhitzen und Zwiebeln anbraten, 2 EL Öl dazugeben und Fleisch anbraten | 2 EL Öl + 2 EL Öl
3 EL Honig |  | 50 g Honig erwärmen, Honig über die Nüsse gießen | 50 g Honig
500 g Mehl |  | 500 g Mehl abwiegen, davon 3 EL Mehl mit der Hefe verrühren | 500 g Mehl
500 ml Milch |  | 500 ml Milch aufkochen, vorher 5 EL Milch abnehmen und mit dem Puddingpulver verrühren | 500 ml Milch
1 l Milch |  | Von 1 l Milch 100 ml Milch abnehmen und mit der Stärke verrühren | 1 l Milch
500 g Nudeln |  | Nudeln kochen, 100 g Nudeln für den nächsten Tag zurücklegen | 500 g Nudeln
1 · Zitrone |  | 1/2 Zitrone auspressen, 1/2 Zitrone in Scheiben schneiden | 1 · Zitrone
1 Bund Dill |  | 1/2 Bund Dill hacken, den restlichen Dill zum Garnieren verwenden | 1 Bund Dill
6 · Eier |  | Eier hart kochen. 4 Eier halbieren, 2 Eier hacken. | 6 · Eier
500 g Mehl | Mehl sieben. | Mehl und 1 TL Salz sieben. | 500 g Mehl + 1 TL Salz
250 ml Milch | Milch und Mehl verrühren. | 300 ml Milch und Mehl verrühren. | 300 ml Milch
250 ml Milch | Hefe in der Milch auflösen. | Hefe in 300 ml Milch auflösen. | 300 ml Milch
250 ml Milch | Hefe in der Milch auflösen. | Hefe in 100 ml Milch auflösen. | 100 ml Milch
250 ml Milch | Hefe in der Milch auflösen. | Hefe in 100 ml Milch auflösen, bis die Milch schäumt. | 100 ml Milch
250 ml Milch | Hefe in der Milch auflösen. | Hefe in 100 ml Milch auflösen, den Rest der Milch zum Teig geben. | 250 ml Milch
2 · Zwiebeln | Zwiebeln würfeln. | 1 Zwiebel würfeln. | 1 · Zwiebeln
2 · Zwiebeln | Zwiebeln würfeln und anbraten. | 3 Zwiebeln würfeln, Zwiebeln glasig dünsten. | 3 · Zwiebeln
3 · Eier | Eier verquirlen. | Eier mit 100 ml Milch verquirlen. | 3 · Eier + 100 ml Milch
200 g Zucker | Butter und Zucker schaumig rühren. | Butter und 150 g Zucker schaumig rühren, dann die Eier einzeln zugeben. | 150 g Zucker
200 g Zucker | Butter und Zucker schaumig rühren. | Butter, Vanillezucker und 150 g Zucker cremig schlagen. | 150 g Zucker
500 g Mehl | Mehl, Salz und Hefe mischen. | Salz, Hefe und Mehl mischen, 300 ml Wasser dazugeben. | 500 g Mehl + 300 ml Wasser
500 g Mehl | Mehl, Salz und Hefe mischen. | Salz und Hefe mit 400 g Mehl mischen. | 400 g Mehl
500 g Mehl | Mehl mit Wasser verkneten. | Mehl mit Wasser verkneten. Nochmals 100 g Mehl unterkneten. | 600 g Mehl
500 g Mehl | Mehl mit Wasser verkneten. | Mehl mit Wasser verkneten, bei Bedarf noch 2 EL Mehl dazu. | 500 g Mehl + 2 EL Mehl
500 g Mehl + 50 g Mehl | Mehl verkneten, mit Mehl bestäuben. | 600 g Mehl verkneten, mit Mehl bestäuben. | 600 g Mehl + 50 g Mehl
500 g Mehl + 50 g Mehl | Mehl verkneten, mit Mehl bestäuben. | Mehl verkneten, mit 30 g Mehl bestäuben und ausrollen. | 500 g Mehl + 30 g Mehl
500 g Mehl + 50 g Mehl + 2 EL Mehl | Mehl verkneten, Mehl unterheben, mit Mehl bestäuben | Mehl verkneten, 80 g Mehl unterheben, mit Mehl bestäuben | 500 g Mehl + 80 g Mehl + 2 EL Mehl
500 g Mehl + 50 g Mehl + 2 EL Mehl |  | 500 g Mehl verkneten, 50 g Mehl unterheben, mit 3 EL Mehl bestäuben | 500 g Mehl + 50 g Mehl + 3 EL Mehl
2 EL Mehl + 500 g Mehl | Mit Mehl bestäuben, Mehl verkneten | Mit Mehl bestäuben, 600 g Mehl verkneten | 2 EL Mehl + 600 g Mehl
100 g Butter + 50 g Butter | Butter schmelzen. Butter in Flöckchen daraufsetzen. | Butter schmelzen. 30 g Butter in Flöckchen daraufsetzen. | 100 g Butter + 30 g Butter
50 g Butter + 100 g Butter | Butter schmelzen. Butter in Flöckchen daraufsetzen. | Butter schmelzen. 120 g Butter in Flöckchen daraufsetzen. | 50 g Butter + 120 g Butter
200 g Butter | Butter mit Zucker verrühren. | Form mit 1 EL Butter fetten. Butter mit Zucker verrühren. | 200 g Butter + 1 EL Butter
200 g Butter | Die Butter mit Zucker verrühren. | Eine Form mit 20 g Butter fetten. Butter mit Zucker verrühren. | 220 g Butter
200 g Butter | Butter schmelzen. | Ofen vorheizen, Form mit etwas Butter fetten, 250 g Butter schmelzen. | 250 g Butter
3 · Eier + 200 g Zucker | Eier und Zucker schaumig schlagen, Mehl unterheben. | Eier und Zucker schaumig schlagen, 200 g Mehl unterheben. | 3 · Eier + 200 g Zucker + 200 g Mehl
500 g Tomaten | Tomaten köcheln lassen, würzen und servieren. | Tomaten köcheln lassen, würzen, noch 100 g Tomaten würfeln, unterheben und servieren. | 600 g Tomaten
500 g Nudeln + 200 g Speck | Nudeln kochen. Speck auslassen. Nudeln mit dem Speck mischen. | 400 g Nudeln kochen. Speck auslassen. Nudeln mit dem Speck mischen. | 400 g Nudeln + 200 g Speck
500 g Nudeln + 200 g Speck | Nudeln kochen. Speck auslassen. Nudeln mit dem Speck mischen. | Nudeln kochen. Speck auslassen. 400 g Nudeln mit dem Speck mischen. | 400 g Nudeln + 200 g Speck oder 500 g Nudeln + 200 g Speck
500 g Mehl + 100 g Zucker | Mehl und Zucker mischen | 400 g Mehl und 80 g Zucker mischen | 400 g Mehl + 80 g Zucker
– · Salz | Mit Salz würzen. | Mit 1 TL Salz würzen, nach dem Kochen nochmals mit Salz abschmecken. | 1 TL Salz
– · Öl | Öl erhitzen. | 3 EL Öl erhitzen. | 3 EL Öl
250 ml Wasser | Wasser zugeben. | 300 ml lauwarmes Wasser zugeben. | 300 ml Wasser
1 · Zwiebel | Zwiebel würfeln. | 2 kleine Zwiebeln würfeln. | 2 · Zwiebel
500 g Mehl | 200 g Mehl verrühren, das restliche Mehl unterkneten. | 250 g Mehl verrühren, das restliche Mehl unterkneten. | 500 g Mehl
500 g Mehl | 200 g Mehl verrühren, das restliche Mehl unterkneten. | 200 g Mehl verrühren, das restliche Mehl unterkneten, noch 100 g Mehl dazu. | ?
2 · Zwiebeln + 500 g Hackfleisch | Zwiebeln anbraten, Hackfleisch zugeben. | Hackfleisch krümelig braten, 3 Zwiebeln zugeben und mitbraten. | 3 · Zwiebeln + 500 g Hackfleisch
500 g Hackfleisch | Alles anbraten. | 600 g Hackfleisch krümelig braten. Das Hackfleisch salzen und pfeffern. | 600 g Hackfleisch
250 g Speck | Alles in die Pfanne geben. | 100 g Speck in die Pfanne geben. | ?
4 · Eier | Teig rühren. | Teig aus 3 Eiern und Milch rühren. | 3 · Eier
200 g Zucker | Zucker karamellisieren. | Zucker karamellisieren, mit Sahne ablöschen, weitere 50 g Zucker einrühren. | 250 g Zucker
100 g Parmesan | Parmesan reiben. | Parmesan reiben, 2 EL Parmesan zum Bestreuen beiseitestellen. | 100 g Parmesan
2 EL Öl + 2 EL Öl | Öl erhitzen, Zwiebeln anbraten. Öl dazugeben, Fleisch anbraten. | Öl erhitzen, Zwiebeln anbraten. 3 EL Öl dazugeben, Fleisch anbraten. | 2 EL Öl + 3 EL Öl
400 g Reis | Reis waschen und kochen. | Reis in 800 ml Wasser kochen. | 400 g Reis + 800 ml Wasser
400 g Reis | Reis waschen und kochen. | 300 g Reis waschen. Reis in 600 ml Wasser 15 Minuten kochen, Reis auflockern. | 300 g Reis + 600 ml Wasser
1 Dose Kokosmilch | Kokosmilch angießen. | 2 Dosen Kokosmilch angießen. Etwas Kokosmilch zum Servieren aufheben. | 2 Dose Kokosmilch
250 g Mascarpone | Mascarpone glatt rühren. | 200 g Mascarpone glatt rühren und die Hälfte der Mascarpone auf die Löffelbiskuits streichen. | 200 g Mascarpone
400 g Nudeln | Nudeln kochen. | Nudeln kochen, pro Person 100 g Nudeln rechnen. | 400 g Nudeln
300 g Zucker | Zucker schmelzen. | Backblech mit Zucker bestreuen, 200 g Zucker schmelzen. | 200 g Zucker
500 g Erdbeeren | Erdbeeren waschen. | Erdbeeren waschen. 400 g Erdbeeren pürieren. | 500 g Erdbeeren oder 400 g Erdbeeren
500 g Erdbeeren | Erdbeeren mit Zucker mischen. | Erdbeeren waschen und putzen. 400 g Erdbeeren pürieren. | 500 g Erdbeeren oder 400 g Erdbeeren
1 kg Kartoffeln | Kartoffeln schälen. | Kartoffeln schälen. 800 g Kartoffeln in Scheiben schneiden. | 1 kg Kartoffeln oder 800 g Kartoffeln
1 kg Kartoffeln | Kartoffeln kochen. | Kartoffeln kochen, 200 g Kartoffeln zerdrücken. | 1 kg Kartoffeln
6 · Eier | Eier hart kochen. | Eier hart kochen. 4 Eier halbieren, 2 Eier hacken. | 6 · Eier
500 g Nudeln | Nudeln kochen. | Nudeln kochen. Für 500 g Nudeln 5 l Wasser nehmen. | 500 g Nudeln + 5 l Wasser
3 · Eier | Eier aufschlagen. | Eier aufschlagen: 3 Eier und 1 Prise Salz verquirlen. | 3 · Eier + 1 Prise Salz
500 g Mehl | Mehl in eine Schüssel geben. | Mehl in eine Schüssel geben. 250 g Mehl mit der Hefe verrühren, 250 g Mehl unterkneten. | 500 g Mehl
500 g Nudeln | Nudeln kochen. | Nudeln kochen. Nudeln abgießen, 100 g Nudeln für die Suppe aufheben. | 500 g Nudeln
2 · Zwiebeln + 2 EL Öl | Zwiebeln in Öl anbraten. | Öl erhitzen und 3 Zwiebeln darin glasig dünsten. Die Zwiebeln herausnehmen. | 3 · Zwiebeln + 2 EL Öl
500 g Zwiebeln + 2 EL Öl | Zwiebeln in Öl anbraten. | Öl erhitzen und 200 g Zwiebeln darin glasig dünsten. Die Zwiebeln herausnehmen. | 200 g Zwiebeln + 2 EL Öl
1 kg Kartoffeln | Die Kartoffeln kochen und stampfen. | 400 g Kartoffeln weich kochen, Kartoffeln abgießen und stampfen. | 400 g Kartoffeln
1 l Milch | Die Milch erhitzen. | 400 ml Milch erhitzen, bis die Milch dampft. | 400 ml Milch
500 g Mehl | Das Mehl sieben. | 200 g Mehl sieben und das Mehl mit Salz mischen. | 200 g Mehl
500 g Mehl | Das Mehl sieben. | 200 g Mehl sieben. | 200 g Mehl
200 g Zucker + 4 · Eier | Eier mit Zucker schlagen. | Eier trennen. Eigelb mit 150 g Zucker schlagen, Eiweiß mit 50 g Zucker steif schlagen. | 200 g Zucker + 4 · Eier
200 g Zucker | Zucker mit den Eiern schlagen. | Zucker mit den Eiern schlagen, dabei 150 g Zucker sofort und 50 g Zucker später zugeben. | 200 g Zucker
500 g Mehl + 100 g Zucker + 80 g Butter | Mehl, Zucker und Butter verkneten. | Mehl, 120 g Zucker und Butter verkneten, kalt stellen. | 500 g Mehl + 120 g Zucker + 80 g Butter
500 g Mehl + 100 g Zucker + 80 g Butter | Mehl, Zucker und Butter verkneten. | Butter, Zucker und 450 g Mehl verkneten. | 450 g Mehl + 100 g Zucker + 80 g Butter
1 Würfel Hefe | Hefe zerbröseln. | 1/2 Würfel Hefe zerbröseln. | 0.5 Würfel Hefe
 |  | 4 cl Gin, 2 cl Zitronensaft und 1 cl Zuckersirup mit Eis shaken. | 4 cl Gin + 2 cl Zitronensaft + 1 cl Zuckersirup
 |  | 1 Banane, 150 g Himbeeren und 200 ml Hafermilch fein pürieren. | 1 · Banane + 150 g Himbeeren + 200 ml Hafermilch
 |  | Je 100 g Mandeln und Haselnüsse mahlen. | ?
 |  | Jeweils 1 TL Kreuzkümmel, Koriander und Kurkuma in der Pfanne rösten. | ?
 |  | Zutaten für den Teig: 250 g Mehl, 125 g Butter, 1 Ei. Alles rasch verkneten. | 250 g Mehl + 125 g Butter + 1 · Ei
 |  | Belag: 3 Tomaten in Scheiben, 125 g Mozzarella, etwas Basilikum | 3 · Tomaten + 125 g Mozzarella oder 3 · Tomaten + 125 g Mozzarella + – · Basilikum
 |  | ca. 500 g Kürbis würfeln und mit 1 EL Öl vermengen. | 500 g Kürbis + 1 EL Öl
 |  | Ca. 1,5 kg Rinderbraten rundherum anbraten, mit 1/2 l Rotwein ablöschen. | 1.5 kg Rinderbraten + 0.5 l Rotwein
 |  | 2–3 EL Paniermehl unterkneten | ?
 |  | Den Ofen auf 200 Grad vorheizen, 8 Brötchen halbieren. | 8 · Brötchen
 |  | In 2 l Salzwasser 12 Knödel 20 Min. ziehen lassen. | 2 l Salzwasser + 12 · Knödel
 |  | 500g Mehl, 10g Salz und 350ml Wasser 8min kneten | 500 g Mehl + 10 g Salz + 350 ml Wasser
 |  | 1 Pck. Vanillezucker und 2 Becher Schmand verrühren | 1 Packung Vanillezucker + 2 Becher Schmand
 |  | Zwei Eier und drei Esslöffel Mehl verquirlen | 2 · Eier + 3 EL Mehl oder nichts
 |  | Marinade: 6 EL Öl, 3 EL Sojasauce, 2 EL Honig und 1 TL Paprikapulver verrühren. Fleisch darin 4 Std. ziehen lassen. | 6 EL Öl + 3 EL Sojasauce + 2 EL Honig + 1 TL Paprikapulver
 |  | 2 EL Erdnussöl im Wok stark erhitzen, 200 g Zuckerschoten 3 Min. pfannenrühren, mit 1 EL Fischsoße und 1 TL Zucker würzen | 2 EL Erdnussöl + 200 g Zuckerschoten + 1 EL Fischsoße + 1 TL Zucker
 |  | Pfannkuchen: 250 g Mehl, 1/2 Liter Milch, 3 Eier und 1 Prise Salz verrühren, 20 min quellen lassen. Ergibt 8 Stück. | 250 g Mehl + 0.5 l Milch + 3 · Eier + 1 Prise Salz
 |  | 200 g Zucker in den Topf geben. Sobald die 200 g Zucker geschmolzen sind, mit 100 ml Wasser ablöschen. | 200 g Zucker + 100 ml Wasser
 |  | 250 gr. Mehl und 2 Eßlöffel Zucker verühren | 250 g Mehl + 2 EL Zucker
 |  | 2 el öl in die pfanne, 1 zwiebel rein | ?
 |  | Je 2 EL Olivenöl und Balsamico verrühren. | ?
 |  | Mehl (300 g), Zucker (100 g) und Butter (200 g) verkneten | ?
 |  | 1 1/2 TL Backpulver unter 200 g Mehl mischen | 1.5 TL Backpulver + 200 g Mehl
 |  | Salz, Pfeffer, 1 TL Senf, 3 EL Essig und 6 EL Öl zu einem Dressing schlagen | 1 TL Senf + 3 EL Essig + 6 EL Öl oder – · Salz + – · Pfeffer + 1 TL Senf + 3 EL Essig + 6 EL Öl
 |  | 1 gehäuften EL Mehl mit 2 gestrichenen TL Kakao mischen | 1 EL Mehl + 2 TL Kakao
 |  | Gut 300 g Rhabarber schälen, mit knapp 1/8 l Wasser und 80 g Zucker weich dünsten | 300 g Rhabarber + 0.125 l Wasser + 80 g Zucker
 |  | In 4 Schälchen verteilen und mit 4 Minzblättern garnieren | 4 · Minzblätter oder 4 · Minzblättern
 |  | 150 g Joghurt mit 1 EL Honig verrühren, 2 EL Joghurt für die Deko abnehmen. | 150 g Joghurt + 1 EL Honig
 |  | 1 Glas Kirschen abtropfen lassen, den Saft auffangen. 250 ml Kirschsaft mit 1 Pck. Puddingpulver aufkochen. | 1 Glas Kirschen + 1 Packung Puddingpulver oder 1 Glas Kirschen + 250 ml Kirschsaft + 1 Packung Puddingpulver
2 kg Erdbeeren + 1 kg Gelierzucker |  | 2 kg Erdbeeren putzen und vierteln. Mit 1 kg Gelierzucker mischen und 3 Stunden Saft ziehen lassen. 4 Minuten sprudelnd kochen, heiß in 6 Gläser füllen. | 2 kg Erdbeeren + 1 kg Gelierzucker
1 kg Gurken + 250 ml Essig + 500 ml Wasser |  | 1 kg Gurken in Gläser schichten. Für den Sud 300 ml Essig, 500 ml Wasser und 2 EL Zucker aufkochen, je Glas 1 TL Senfkörner dazu. | 1 kg Gurken + 300 ml Essig + 500 ml Wasser + 2 EL Zucker oder 1 kg Gurken + 300 ml Essig + 500 ml Wasser + 2 EL Zucker + 1 TL Senfkörner
3 kg Zwetschgen + 500 g Zucker |  | 3 kg Zwetschgen entsteinen, mit 500 g Zucker über Nacht ziehen lassen, bei 120 °C 4 Stunden im Ofen einkochen | 3 kg Zwetschgen + 500 g Zucker
6 EL Zucker |  | Pro Glas 2 EL Zucker einfüllen und mit Wasser aufgießen | 6 EL Zucker
500 g Weizenmehl + 100 g Weizenmehl |  | Für den Vorteig 100 g Weizenmehl mit 100 ml Wasser verrühren. Nach 12 Stunden 500 g Weizenmehl und 250 ml Wasser dazugeben. | 600 g Weizenmehl + 350 ml Wasser
500 g Weizenmehl + 350 ml Wasser |  | Vorteig: 100 g Weizenmehl, 100 ml Wasser. Hauptteig: 400 g Weizenmehl, 250 ml Wasser. | 500 g Weizenmehl + 350 ml Wasser
6 · Eier + 180 g Zucker + 120 g Mehl |  | 6 Eier trennen. Eiweiß mit 60 g Zucker steif schlagen, Eigelb mit 120 g Zucker weißschaumig rühren. 120 g Mehl darübersieben. | 6 · Eier + 180 g Zucker + 120 g Mehl
600 ml Sahne + 3 Packung Sahnesteif |  | 400 ml Sahne mit 2 Päckchen Sahnesteif schlagen und auf den Boden streichen. Restliche Sahne mit 1 Päckchen Sahnesteif schlagen, Torte damit einstreichen. | 600 ml Sahne + 3 Packung Sahnesteif
1 · Biskuitboden + 300 g Himbeeren |  | Biskuitboden 2 x waagerecht durchschneiden, 200 g Himbeeren darauf verteilen, 100 g Himbeeren für die Deko zur Seite legen. | 1 · Biskuitboden + 300 g Himbeeren
300 g Linsen + 2 l Gemüsebrühe + 3 · Möhren |  | Linsen mit 2 l Gemüsebrühe aufkochen, 3 Möhren und 1 Stange Lauch klein schneiden, nach 20 Min. zugeben. | 300 g Linsen + 2 l Gemüsebrühe + 3 · Möhren + 1 Stange Lauch
500 g Suppenfleisch + 1 Bund Suppengrün |  | Suppenfleisch in 2 l Wasser aufsetzen, 1 Bund Suppengrün, 2 Lorbeerblätter und 5 Pfefferkörner dazu, 2 Std. köcheln | 500 g Suppenfleisch + 1 Bund Suppengrün + 2 l Wasser + 2 · Lorbeerblätter + 5 · Pfefferkörner
300 g Hähnchenbrust + 4 EL Sojasoße |  | Hähnchenbrust in Streifen schneiden und in 2 EL Sojasoße marinieren. Gemüse scharf anbraten, mit der übrigen Sojasoße ablöschen. | 300 g Hähnchenbrust + 4 EL Sojasoße
1.2 l Gemüsebrühe + 300 g Risottoreis + 100 ml Weißwein |  | Risottoreis glasig dünsten, mit 100 ml Weißwein ablöschen. Nach und nach je 1 Kelle Gemüsebrühe angießen, bis der Reis nach 18 Minuten bissfest ist. | 1.2 l Gemüsebrühe + 300 g Risottoreis + 100 ml Weißwein
4 cl Wodka + 100 ml Tomatensaft |  | 4 cl Wodka und 120 ml Tomatensaft auf Eis gießen, 3 Spritzer Tabasco dazu. | 4 cl Wodka + 120 ml Tomatensaft + 3 Spritzer Tabasco oder 4 cl Wodka + 120 ml Tomatensaft + 3 · Spritzer Tabasco oder 4 cl Wodka + 120 ml Tomatensaft
300 g Mehl + 200 g Butter + 100 g Zucker |  | 300 g Mehl, 200 g Butter und 100 g Zucker verkneten (Butter muss kalt sein), 1 Std. kühlen. Auf etwas Mehl 3 mm dick ausrollen. | 300 g Mehl + 200 g Butter + 100 g Zucker
150 g Puderzucker |  | Plätzchen mit Puderzucker bestäuben, aus 100 g Puderzucker und 2 EL Wasser einen Guss rühren. | 150 g Puderzucker + 2 EL Wasser oder 100 g Puderzucker + 2 EL Wasser
8 · Brötchen + 250 ml Milch + 3 · Eier |  | 8 altbackene Brötchen würfeln, mit 250 ml heißer Milch übergießen, 10 Min. ziehen lassen, dann 3 Eier unterkneten | 8 · Brötchen + 250 ml Milch + 3 · Eier
4 Scheibe Brot + 2 · Eier |  | 4 Scheiben Brot in verquirltem Ei wenden (2 Eier reichen), in 1 EL Butter ausbacken. | 4 Scheibe Brot + 2 · Eier + 1 EL Butter
400 g Feta |  | Feta zerbröseln, 100 g für den Salat aufheben. | 400 g Feta
1 l Milch + 200 g Grieß |  | Milch mit 1 Prise Salz aufkochen, Grieß einrieseln lassen. 5 Min. quellen lassen, dabei evtl. noch 100 ml Milch zugeben. | 1.1 l Milch + 200 g Grieß + 1 Prise Salz oder 1 l Milch + 200 g Grieß + 1 Prise Salz
6 · Tomaten + 2 · Zwiebeln |  | 4 Tomaten würfeln, die übrigen 2 Tomaten in Scheiben schneiden. Zwiebeln in Ringe schneiden. | 6 · Tomaten + 2 · Zwiebeln
250 g Mehl |  | 250 g Mehl in die Schüssel. Zu den 250 g Mehl die Butter geben. | 250 g Mehl
1 · Zwiebel |  | 1 Zwiebel (ca. 80 g) fein würfeln, 1 Möhre (geschält) raspeln. | 1 · Zwiebel + 1 · Möhre
100 g Butter |  | Butter (100 g) mit Zucker (80 g) cremig schlagen. | ?
500 g Hackfleisch + 2 · Zwiebeln + 2 Dose Tomaten |  | Soße: 2 Zwiebeln fein würfeln und in 2 EL Öl glasig dünsten. 500 g Hackfleisch dazu, krümelig braten. 2 Dosen Tomaten angießen, 1 Std. köcheln. Béchamel: 50 g Butter schmelzen, 50 g Mehl einrühren, 500 ml Milch angießen. | 500 g Hackfleisch + 2 · Zwiebeln + 2 Dose Tomaten + 2 EL Öl + 50 g Butter + 50 g Mehl + 500 ml Milch
250 g Mascarpone + 500 g Quark + 100 g Zucker + 1 Packung Löffelbiskuits |  | CREME: 250 g Mascarpone, 500 g Quark und 100 g Zucker glatt rühren. SCHICHTEN: Löffelbiskuits in 200 ml Kaffee tauchen, die Hälfte der Creme darauf, dann 300 g Himbeeren. | 250 g Mascarpone + 500 g Quark + 100 g Zucker + 1 Packung Löffelbiskuits + 200 ml Kaffee + 300 g Himbeeren
1 EL Speisestärke |  | 1 EL Speisestärke mit 2 EL Wasser anrühren, ersatzweise 2 EL Mehl nehmen. | 1 EL Speisestärke + 2 EL Wasser
2 · Zwiebeln |  | 2 bis 3 Zwiebeln in Ringe schneiden | 2 · Zwiebeln oder 3 · Zwiebeln oder 2.5 · Zwiebeln
100 g Butter + 50 g Butter |  | 100 g Butter mit Mehl verkneten, für die Streusel 75 g Butter schmelzen. | 175 g Butter
300 ml Milch + 200 ml Milch |  | 200 ml Milch mit der Hefe verrühren, 350 ml Milch zum Grießbrei | 550 ml Milch
2 · Karotten + 1 · Zucchini |  | Karotten: 3 Stück, Zucchini: 1 Stück, beides würfeln. | ?
250 g Champignons |  | Pilze putzen: 400 g Champignons und 100 g Pfifferlinge. | 400 g Champignons + 100 g Pfifferlinge
– · Olivenöl |  | Auberginen mit 3 EL Olivenöl bepinseln, grillen, vor dem Servieren nochmals 1 EL Olivenöl darüberträufeln. | 4 EL Olivenöl
1 kg Spargel + 80 g Butter + 1 TL Zucker |  | Spargel schälen. In einem großen Topf Wasser mit 1 TL Zucker, 1 TL Salz und 1 EL Butter aufkochen, Spargel 12 Min. garen. Restliche Butter bräunen. | 1 kg Spargel + 80 g Butter + 1 TL Zucker + 1 TL Salz
6 · Eier + 100 ml Milch |  | 5 Eier mit Milch und 2 Prisen Salz verquirlen | 5 · Eier + 100 ml Milch + 2 Prise Salz
2 · Avocados |  | Avocado halbieren, Fruchtfleisch mit 1 EL Limettensaft zerdrücken. | 2 · Avocados + 1 EL Limettensaft
500 g Hackfleisch + 1 · Ei + 50 g Semmelbrösel |  | Hackfleisch mit 1 Ei, 50 g Semmelbröseln und 1 TL Senf verkneten. Daraus 8 Frikadellen formen und in 3 EL Öl von jeder Seite 4 Min. braten. | 500 g Hackfleisch + 1 · Ei + 50 g Semmelbrösel + 1 TL Senf + 3 EL Öl
3 EL Zucker |  | Johannisbeeren mit Zucker bestreuen (3 EL Zucker, bei sauren Beeren 4 EL Zucker). | 3 EL Zucker oder 4 EL Zucker
100 ml Öl |  | Öl in 2 Portionen unterschlagen: erst 50 ml Öl tropfenweise, dann 50 ml Öl im dünnen Strahl. | 100 ml Öl
400 ml Sahne |  | 2 x 200 ml Sahne getrennt steif schlagen | 400 ml Sahne
200 g Butter |  | 2 Bleche mit Backpapier belegen, 200 g Butter cremig rühren. | 200 g Butter
5 · Eiweiß + 250 g Zucker |  | 4 Eiweiß mit 200 g Zucker zu Baiser schlagen, 2 Stunden bei 90 °C trocknen. | 4 · Eiweiß + 200 g Zucker
1 kg Schweinenacken + 3 EL Senf |  | Schweinenacken in 6 Scheiben schneiden, mit Senf einreiben, 1 EL Senf für die Soße aufheben. | 1 kg Schweinenacken + 3 EL Senf
150 g Bacon |  | 12 Scheiben Bacon um die Datteln wickeln | 12 Scheibe Bacon
500 g Mehl + 1 Würfel Hefe + 250 ml Milch |  | 250 ml Milch lauwarm erwärmen, Hefe hineinbröckeln, mit 1 TL Zucker und 5 EL Mehl zu einem Vorteig rühren. 15 Min. gehen lassen. Restliches Mehl, 80 g Butter und 1 Ei unterkneten. | 500 g Mehl + 1 Würfel Hefe + 250 ml Milch + 1 TL Zucker + 80 g Butter + 1 · Ei
300 g Reis + 600 ml Wasser |  | 1 Teil Reis mit 2 Teilen Wasser aufkochen, 12 Minuten quellen lassen | 300 g Reis + 600 ml Wasser
4 EL Olivenöl + 2 · Auberginen |  | 2 Auberginen längs halbieren, mit der Hälfte des Olivenöls bestreichen, 30 Min. backen, Fruchtfleisch mit 2 EL Olivenöl pürieren. | 4 EL Olivenöl + 2 · Auberginen
500 g Roggenmehl + 10 g Salz | Mehl und Salz mischen. | 450 g Roggenmehl und 12 g Salz mischen. | 450 g Roggenmehl + 12 g Salz
1 kg Mehl + 42 g Hefe | Hefe in Wasser auflösen, zum Mehl geben. | 21 g Hefe in 600 ml Wasser auflösen, zum Mehl geben. | 1 kg Mehl + 21 g Hefe + 600 ml Wasser
1 Würfel Hefe | Hefe zerbröckeln. | 20 g Hefe zerbröckeln. | 20 g Hefe
3 EL Körner | Körner unterkneten. | Körner unterkneten, Laib mit weiteren 2 EL Körner bestreuen. | 5 EL Körner
200 g Puderzucker | Puderzucker mit Zitronensaft glatt rühren. | 250 g Puderzucker mit 3 EL Zitronensaft glatt rühren. | 250 g Puderzucker + 3 EL Zitronensaft
500 g Quark + 3 · Eier + 100 g Zucker | Quark, Eier und Zucker verrühren. | Quark, 4 Eier und Zucker verrühren. 1 Päckchen Puddingpulver unterrühren. | 500 g Quark + 4 · Eier + 100 g Zucker + 1 Packung Puddingpulver
250 g Butter + 500 g Puderzucker | Butter aufschlagen, Puderzucker unterrühren. | Butter 5 Minuten aufschlagen, Puderzucker in 3 Portionen unterrühren. | 250 g Butter + 500 g Puderzucker
3 Blatt Gelatine | Gelatine einweichen. | 6 Blatt Gelatine 5 Minuten in kaltem Wasser einweichen. | 6 Blatt Gelatine
4 · Würstchen | Würstchen in Scheiben schneiden. | 6 Würstchen in Scheiben schneiden, 2 davon für die Kinder ganz lassen. | 6 · Würstchen
1 kg Weißkohl | Kohl hobeln. | 1/2 Weißkohl hobeln. | ?
250 g Mie-Nudeln | Nudeln nach Packungsangabe garen. | 200 g Mie-Nudeln nach Packungsangabe garen. | 200 g Mie-Nudeln
60 g Parmesan + 50 g Butter | Butter und Parmesan unterrühren. | 40 g kalte Butter und Parmesan unterrühren, 5 Min. ruhen lassen. | 60 g Parmesan + 40 g Butter
6 EL Öl | Öl mit den Gewürzen verrühren. | Öl mit den Gewürzen verrühren, Fleisch einlegen. Beim Grillen mit 2 EL Öl bepinseln. | 8 EL Öl oder 6 EL Öl
2 · Bananen + 200 ml Orangensaft | Alles mixen. | Alles mit 4 Eiswürfeln mixen. | 2 · Bananen + 200 ml Orangensaft + 4 · Eiswürfel oder 2 · Bananen + 200 ml Orangensaft + 4 · Eiswürfeln
1 · Limette | Limette achteln. | 2 Limetten achteln und mit 2 EL Rohrzucker zerstoßen. | 2 · Limette + 2 EL Rohrzucker
200 g gemahlene Mandeln + 3 · Eiweiß | Eiweiß steif schlagen, Mandeln unterheben. | 4 Eiweiß steif schlagen, Mandeln unterheben. | 200 g gemahlene Mandeln + 4 · Eiweiß
100 g Marmelade | Plätzchen füllen. | Je 1 TL Marmelade auf die Plätzchen geben. | 100 g Marmelade
1 kg Kartoffeln + 150 g Kartoffelstärke | Kartoffeln pressen, Kartoffelstärke unterkneten. | Kartoffeln pressen, 200 g Kartoffelstärke unterkneten. | 1 kg Kartoffeln + 200 g Kartoffelstärke
8 · Brötchen | Brötchen würfeln. | Brötchen würfeln, aus der Masse 12 Knödel formen. | 8 · Brötchen
500 g Nudeln + 1 Flasche Ketchup | Nudeln kochen, Ketchup dazu. | Nudeln kochen, pro Kind 1 EL Ketchup darüber. | 500 g Nudeln + 1 Flasche Ketchup
12 · Fischstäbchen | Fischstäbchen braten. | 15 Fischstäbchen braten, je Kind 5 Stück. | 15 · Fischstäbchen
300 g Reis | Reis vom Vortag anbraten. | Reis vom Vortag mit 2 Eiern anbraten. | 300 g Reis + 2 · Eiern oder 300 g Reis + 2 · Eier oder 300 g Reis + 2 · Ei
500 ml Sahne | Sahne steif schlagen. | Sahne steif schlagen (300 ml Sahne), den Rest aufkochen. | 500 ml Sahne
1 · Hähnchen | Hähnchen würzen. | Hähnchen würzen und bei 200 °C 60 Minuten auf der 2. Schiene braten. | 1 · Hähnchen
400 g Spaghetti | Spaghetti kochen. | Spaghetti 8 bis 10 Minuten in 4 Liter Wasser kochen, 1 Tasse Nudelwasser auffangen. | 400 g Spaghetti + 4 l Wasser oder 400 g Spaghetti + 4 l Wasser + 1 Tasse Nudelwasser
750 g Spargel | Spargel schälen. | Spargel schälen, ein Drittel davon in 2 cm lange Stücke schneiden. | 750 g Spargel
400 g Feta | Feta zerbröseln. | Feta zerbröseln, 100 g davon für den Salat aufheben. | 400 g Feta
6 · Tomaten | Tomaten häuten. | Tomaten häuten: 4 Stück würfeln, 2 pürieren. | 6 · Tomaten
200 g Zucker + 1 Packung Vanillezucker | Zucker und Vanillezucker mischen. | Zucker und 2 Päckchen Vanillezucker mischen. | 200 g Zucker + 2 Packung Vanillezucker
1 l Milch + 1 Dose Kokosmilch | Milch und Kokosmilch erhitzen. | 500 ml Milch und Kokosmilch erhitzen. | 500 ml Milch + 1 Dose Kokosmilch
2 EL Öl + 1 TL Sesamöl | Öl erhitzen, mit Sesamöl abschmecken. | 3 EL Öl erhitzen, mit 2 TL Sesamöl abschmecken. | 3 EL Öl + 2 TL Sesamöl
500 g Kartoffeln + 500 g Süßkartoffeln | Kartoffeln und Süßkartoffeln würfeln. | 300 g Süßkartoffeln und Kartoffeln würfeln. | 500 g Kartoffeln + 300 g Süßkartoffeln
100 g brauner Zucker + 100 g weißer Zucker | Beide Zuckersorten mit der Butter schlagen. | 150 g braunen Zucker und den weißen Zucker mit der Butter schlagen. | 150 g brauner Zucker + 100 g weißer Zucker
1 · rote Paprika + 1 · gelbe Paprika | Paprika würfeln. | 2 rote Paprika und 1 gelbe Paprika würfeln. | 2 · rote Paprika + 1 · gelbe Paprika
2 TL Backpulver + 300 g Mehl | Mehl mit Backpulver mischen. | Mehl mit 1 Päckchen Backpulver mischen. | 1 Packung Backpulver + 300 g Mehl
200 g Frischkäse + 100 g Käse | Frischkäse verrühren, Käse darüberreiben. | Frischkäse verrühren, 150 g Käse darüberreiben. | 200 g Frischkäse + 150 g Käse
1 Bund Frühlingszwiebeln + 1 · Zwiebel | Zwiebel und Frühlingszwiebeln schneiden. | 2 Zwiebeln und Frühlingszwiebeln schneiden. | 1 Bund Frühlingszwiebeln + 2 · Zwiebel
500 g Mehl | Mehl sieben. | Mehl sieben, mit 1Tl Salz vermischen. | 500 g Mehl + 1 TL Salz
100 g Butter | Butter schmelzen | 120gr Butter schmelzen | 120 g Butter
3 · Eier | Eier schaumig rühren | 5 eier schaumig rühren | ?
4 · Burgerbrötchen + 4 Scheibe Käse | Brötchen belegen. | Brötchen mit je 1 Scheibe Käse belegen. | 4 · Burgerbrötchen + 4 Scheibe Käse
1 Glas Pesto | Nudeln mit Pesto mischen. | Nudeln mit Pesto mischen (pro Portion 2 EL Pesto). | 1 Glas Pesto
200 g Mehl + 200 g Zucker | Mehl und Zucker mischen. | Je 250 g Mehl und Zucker mischen. | ?
3 EL Sesam | Mit Sesam bestreuen. | Jede Portion mit 1 EL Sesam bestreuen. | 3 EL Sesam
1 Dose Kichererbsen | Kichererbsen abgießen. | 2 Dosen Kichererbsen (à 400 g) abgießen. | 2 Dose Kichererbsen
2 · Hähnchenbrustfilets | Fleisch würfeln. | 3 Hähnchenbrustfilets (ca. 600 g) würfeln. | 3 · Hähnchenbrustfilets
1 kg Gulasch + 3 · Zwiebeln + 2 EL Paprikapulver + 500 ml Brühe | Fleisch anbraten, Zwiebeln dazu. Paprikapulver darüberstäuben, Brühe angießen. 2 Stunden schmoren. | Fleisch anbraten, 4 Zwiebeln dazu. Paprikapulver und 1 EL Tomatenmark einrühren, Brühe angießen. 2 Stunden schmoren. | 1 kg Gulasch + 4 · Zwiebeln + 2 EL Paprikapulver + 500 ml Brühe + 1 EL Tomatenmark
200 g Zucker + 3 · Eier | Zucker mit Eiern schlagen. | Eier 10 Minuten schlagen. | 200 g Zucker + 3 · Eier
300 ml Sahne + 200 g Schokolade | Sahne aufkochen, Schokolade darin schmelzen. | Sahne mit 1 EL Zucker aufkochen, Schokolade darin schmelzen, 30 g Butter unterrühren. | 300 ml Sahne + 200 g Schokolade + 1 EL Zucker + 30 g Butter
300 ml Sahne | Sahne schlagen. | Sahne schlagen, nochmal 100 ml Sahne für die Soße. | 400 ml Sahne
100 g Haferflocken + 250 ml Milch | Haferflocken in Milch einweichen. | Haferflocken in 300 ml Milch einweichen, morgens 1 Apfel hineinreiben und mit 2 EL Joghurt verrühren. | 100 g Haferflocken + 300 ml Milch + 1 · Apfel + 2 EL Joghurt
200 g Zucker | Zucker unterrühren. | Statt 200 g Zucker nur 150 g Zucker unterrühren. | 150 g Zucker
200 g Zucker | Zucker unterrühren. | Zucker unterrühren (es reichen auch 150 g Zucker). | 200 g Zucker oder 150 g Zucker
2 · Eier | Eier unterrühren. | Eier unterrühren, falls der Teig zu trocken ist, 1 weiteres Ei dazugeben. | 3 · Eier oder 2 · Eier
400 ml Wasser | Wasser zugeben. | Wasser zugeben, höchstens 450 ml Wasser. | 400 ml Wasser oder 450 ml Wasser
250 g Magerquark | Quark abtropfen lassen. | 500 g Magerquark (oder 250 g Skyr) abtropfen lassen. | 500 g Magerquark
1.5 kg Schweinebraten | Braten würzen. | 2½ kg Schweinebraten würzen. | 2.5 kg Schweinebraten
1 TL Zimt | Zimt zugeben. | 1/2 TL Zimt und ¼ TL Nelken zugeben. | 0.5 TL Zimt + 0.25 TL Nelken
4 EL Wasser | Wasser unterrühren. | 4-5 EL Wasser unterrühren. | 4 EL Wasser oder 5 EL Wasser oder 4.5 EL Wasser
2 EL Öl + 1 EL Öl | Öl erhitzen und Fleisch anbraten, Öl zugeben und Gemüse braten. | Öl erhitzen und Fleisch anbraten, 2 EL Öl zugeben und Gemüse braten. | 4 EL Öl
1 l Brühe | 250 ml Brühe angießen, restliche Brühe nach und nach zugeben. | 250 ml Brühe angießen, restliche Brühe nach und nach zugeben, mit 1 EL Butter verfeinern. | 1 l Brühe + 1 EL Butter
750 g Äpfel | Je Boden 250 g Äpfel verteilen. | Je Boden 250 g Äpfel dachziegelartig verteilen. | 750 g Äpfel
600 g Kartoffeln + 200 g Karotten | Kartoffeln und Karotten 15 Minuten kochen | Kartoffeln und Karotten 20 Minuten kochen | 600 g Kartoffeln + 200 g Karotten
600 g Kartoffeln + 200 g Karotten | Kartoffeln und Karotten kochen | 600 g Kartoffeln und 300 g Karotten in 1 l Brühe 20 Minuten kochen, 1 Kartoffel zum Andicken zerdrücken. | 600 g Kartoffeln + 300 g Karotten + 1 l Brühe
12 · Garnelen + 3 Zehe Knoblauch | Garnelen mit Knoblauch braten. | 16 Garnelen mit Knoblauch in 3 EL Olivenöl braten, mit dem Saft von 1 Zitrone beträufeln. | 16 · Garnelen + 3 Zehe Knoblauch + 3 EL Olivenöl + 1 · Zitrone
2 Packung Blätterteig | Blätterteig ausrollen. | 1 Rolle Blätterteig ausrollen, mit 200 g Schmand bestreichen. | 1 Rolle Blätterteig + 200 g Schmand
250 g Champignons | Champignons putzen. | Champignons putzen und in Scheiben schneiden. Weitere 250 g Champignons ganz lassen. | 500 g Champignons
1 Becher Sahne | Sahne schlagen. | 1 Becher Sahne (200 g) mit 1 Pck. Sahnesteif schlagen. | 1 Becher Sahne + 1 Packung Sahnesteif
– · Zimt + – · Zucker | Mit Zimt und Zucker bestreuen. | Mit 1 TL Zimt und 3 EL Zucker bestreuen. | 1 TL Zimt + 3 EL Zucker
– · Petersilie | Mit Petersilie bestreuen. | Mit 2 EL gehackter Petersilie bestreuen. | 2 EL Petersilie oder 2 EL gehackte Petersilie oder 2 EL gehackter Petersilie
2 EL Essig + 4 EL Öl | Essig und Öl verrühren. | Essig, 1 TL Senf und Öl verrühren, mit 2 EL Wasser verdünnen. | 2 EL Essig + 4 EL Öl + 1 TL Senf + 2 EL Wasser
800 g Rindfleisch | Fleisch anbraten. | Fleisch in 3 Portionen anbraten, jeweils 1 EL Butterschmalz dazugeben. | 800 g Rindfleisch + 3 EL Butterschmalz oder 800 g Rindfleisch
200 g Couscous | Couscous mit Brühe übergießen. | Couscous mit 250 ml Brühe übergießen, 5 Min. ziehen lassen, mit 1 EL Öl auflockern. | 200 g Couscous + 250 ml Brühe + 1 EL Öl
3 · Bananen | Bananen zerdrücken. | 3 reife Bananen zerdrücken, 1/2 Banane für die Deko aufheben. | 3 · Bananen
250 g Himbeeren + 50 g Puderzucker | Himbeeren mit Puderzucker pürieren. | 200 g Himbeeren mit Puderzucker pürieren, die übrigen Himbeeren auf die Torte legen. | 250 g Himbeeren + 50 g Puderzucker
250 g Himbeeren + 50 g Puderzucker | Himbeeren mit Puderzucker pürieren. | 300 g Himbeeren mit Puderzucker pürieren, ein paar Himbeeren auf die Torte legen. | 300 g Himbeeren + 50 g Puderzucker
1 kg Mehl + 2 Packung Trockenhefe | Mehl und Hefe mischen. | Mehl und Hefe mischen. Für das halbe Rezept 500 g Mehl nehmen. | 1 kg Mehl + 2 Packung Trockenhefe
400 g Kidneybohnen + 2 · Chilischoten | Bohnen abspülen, Chili hacken. | Bohnen abspülen, 1 Chilischote hacken. | 400 g Kidneybohnen + 1 · Chilischoten
500 ml Buttermilch | Buttermilch unterrühren. | 400 ml Buttermilch unterrühren, 2 EL Butter schmelzen und dazugeben. | 400 ml Buttermilch + 2 EL Butter
2 EL Butter + 500 ml Buttermilch | Butter schmelzen, Buttermilch unterrühren. | 50 g Butter schmelzen, Buttermilch unterrühren. | 50 g Butter + 500 ml Buttermilch
1 · Ei + 250 g Eiernudeln | Eiernudeln kochen, mit Ei vermengen. | Eiernudeln kochen, mit 2 Eiern vermengen. | 2 · Ei + 250 g Eiernudeln
1 kg Muscheln + 200 ml Weißwein | Muscheln im Weißwein garen. | Muscheln in 250 ml Weißwein garen, geschlossene Muscheln wegwerfen. | 1 kg Muscheln + 250 ml Weißwein
250 ml Sahne | Sahne angießen. | Die Hälfte der Sahne angießen, 125 ml Sahne steif schlagen. | 250 ml Sahne
100 g Nüsse | Nüsse hacken. | Nüsse hacken und rösten. 2 EL gehackte Nüsse zum Bestreuen zurückbehalten. | 100 g Nüsse
1 Glas Rotkohl + 1 · Apfel | Rotkohl mit Apfel erhitzen. | Rotkohl mit 2 geriebenen Äpfeln erhitzen, 1 EL Johannisbeergelee unterrühren. | 1 Glas Rotkohl + 2 · Apfel + 1 EL Johannisbeergelee
2 · Äpfel | Äpfel reiben. | 1 Apfel reiben, 1 Apfel würfeln. | 2 · Äpfel
30 g Ingwer | Ingwer reiben. | 1 daumengroßes Stück Ingwer reiben. | 1 Stück Ingwer oder 30 g Ingwer
3 · Eier | Eier einzeln unterrühren. | 4 Eier (M) einzeln jeweils 30 Sekunden unterrühren. | 4 · Eier
1 TL Salz | Salz zugeben. | 1 gestrichenen TL Salz zugeben. | 1 TL Salz
800 g Kürbis | Kürbis würfeln. | Etwa 1 kg Kürbis würfeln. | 1 kg Kürbis
1 l Öl | Öl zum Frittieren erhitzen. | Mind. 1,5 l Öl zum Frittieren auf 170 °C erhitzen. | 1.5 l Öl
250 g Kichererbsen | Kichererbsen einweichen. | Kichererbsen 1 Nacht in 1 l Wasser einweichen, am nächsten Tag 1 Std. kochen. | 250 g Kichererbsen + 1 l Wasser
– · Butter | Form fetten. | Eine 26er Form mit Butter fetten. | – · Butter
300 g Zucker | Zucker abwiegen. | Zucker abwiegen und aufteilen (100 g Zucker für den Boden, 200 g Zucker für die Creme). | 300 g Zucker
300 g Mehl + 150 ml Wasser | Mehl und Wasser verkneten. | Mehl und Wasser verkneten, bei Bedarf 1-2 EL Wasser extra zugeben. | 300 g Mehl + 150 ml Wasser oder 300 g Mehl + 150 ml Wasser + 1 EL Wasser oder 300 g Mehl + 150 ml Wasser + 2 EL Wasser
6 · Klöße + 1 kg Rotkohl | Klöße garen. | Klöße garen, für 8 Personen 12 Klöße rechnen. | 12 · Klöße + 1 kg Rotkohl oder 6 · Klöße + 1 kg Rotkohl
`;
