'use strict';
// Real listings from Saudi stores (titles as the stores write them), paired with the answer the matcher must give.
// expect: 'sure' | 'likely' | 'reject'; 'match' means sure or likely.
module.exports=[
 // Same barcode is sure even when the words differ completely.
 {a:{title:'Apple iPhone 15, 128 GB, Blue, 5G',gtin:'195949035319'},b:{title:'آيفون 15 أزرق',gtin:'0195949035319'},expect:'sure',why:'barcode with a leading zero'},
 // Electronics: Arabic vs English for the same phone.
 {a:{title:'ابل ايفون 15 (128 جيجابايت) - أزرق',brand:'Apple'},b:{title:'Apple iPhone 15, 128 GB, Blue, 5G, Apple A16 Bionic',brand:'Apple'},expect:'match',why:'Arabic/English, same storage and colour'},
 {a:{title:'آيفون 15، سعة 128 جيجابايت، أزرق، يدعم شبكة الجيل الخامس مع فيس تايم - النسخة العالمية',brand:'ابل'},b:{title:'Apple iPhone 15 128GB Blue',brand:'Apple'},expect:'match',why:'eXtra Arabic title vs English'},
 {a:{title:'Apple iPhone 15 128GB Blue'},b:{title:'Apple iPhone 15 256GB Blue'},expect:'reject',why:'128GB vs 256GB'},
 {a:{title:'ابل ايفون 15 برو 128 جيجا'},b:{title:'ابل ايفون 15 128 جيجا'},expect:'reject',why:'Pro vs base model'},
 {a:{title:'Apple iPhone 15 Pro Max 256GB Natural Titanium'},b:{title:'Apple iPhone 15 Pro 256GB Natural Titanium'},expect:'reject',why:'Pro Max vs Pro'},
 {a:{title:'Apple iPhone 15 128GB Black'},b:{title:'Apple iPhone 14 128GB Black'},expect:'reject',why:'generation 15 vs 14'},
 {a:{title:'Apple iPhone 15 128GB Black'},b:{title:'Apple iPhone 15 128GB Pink'},expect:'reject',why:'colour differs'},
 {a:{title:'Samsung Galaxy S24 Ultra 12GB RAM 256GB Titanium Gray',mpn:'SM-S928B'},b:{title:'سامسونج جالكسي اس 24 الترا 256 جيجا رمادي تيتانيوم SM-S928B'},expect:'match',why:'model code in both'},
 {a:{title:'Samsung Galaxy S24 Ultra 256GB'},b:{title:'Samsung Galaxy S24 Ultra 512GB'},expect:'reject',why:'storage'},
 {a:{title:'Samsung Galaxy S24 Ultra 256GB',mpn:'SM-S928B'},b:{title:'Samsung Galaxy S24 256GB',mpn:'SM-S921B'},expect:'reject',why:'different model code and tier'},
 {a:{title:'Apple iPhone 15 128GB Blue'},b:{title:'Spigen case for iPhone 15 Blue'},expect:'reject',why:'a case is not the phone'},
 {a:{title:'Sony PlayStation 5 Slim Console Disc Edition'},b:{title:'سوني بلايستيشن 5 سليم نسخة القرص'},expect:'match',why:'PS5 in Arabic'},
 {a:{title:'Apple AirPods Pro (2nd generation) USB-C'},b:{title:'Apple AirPods 4'},expect:'reject',why:'AirPods Pro vs AirPods 4'},
 // Grocery.
 {a:{title:'المراعي حليب طازج كامل الدسم 1 لتر',brand:'المراعي'},b:{title:'Almarai Fresh Milk Full Fat 1L',brand:'Almarai'},expect:'match',why:'1 لتر = 1L'},
 {a:{title:'المراعي حليب طازج كامل الدسم 1 لتر'},b:{title:'المراعي حليب طازج كامل الدسم 2 لتر'},expect:'reject',why:'1L vs 2L'},
 {a:{title:'المراعي حليب طازج كامل الدسم 1 لتر'},b:{title:'المراعي حليب طازج كامل الدسم 1.5 لتر'},expect:'reject',why:'1L vs 1.5L'},
 {a:{title:'المراعي حليب كامل الدسم 200 مل'},b:{title:'المراعي حليب كامل الدسم 6 × 200 مل'},expect:'reject',why:'single vs pack of 6'},
 {a:{title:'المراعي شبيهة قشطة عبوة متعددة 6×170 جرام'},b:{title:'Almarai Cream 170g x 6'},expect:'match',why:'6×170 g both ways'},
 {a:{title:'Almarai Milk Full Fat 1L',gtin:'6281007035705'},b:{title:'Almarai Milk Full Fat 1L',gtin:'6281007035712'},expect:'likely',why:'same words, different barcodes: ask'},
 {a:{title:'المراعي حليب بودرة كامل الدسم 2.25 كجم'},b:{title:'المراعي حليب بودرة كامل الدسم 400 جم'},expect:'reject',why:'2.25 kg vs 400 g'},
 {a:{title:'Almarai Laban Full Fat 1L'},b:{title:'Almarai Fresh Milk Full Fat 1L'},expect:'reject',why:'laban is not milk'},
 {a:{title:'نادك حليب طازج 1 لتر'},b:{title:'المراعي حليب طازج 1 لتر'},expect:'reject',why:'Nadec vs Almarai'},
 // Pharmacy.
 {a:{title:'بانادول اكسترا 24 قرص'},b:{title:'Panadol Extra 24 Tablets'},expect:'match',why:'Arabic/English pharmacy'},
 {a:{title:'بانادول اكسترا 24 قرص'},b:{title:'بانادول اكسترا 48 قرص'},expect:'reject',why:'24 vs 48 tablets'},
 {a:{title:'Panadol Advance 500mg 24 tablets'},b:{title:'Panadol Extra 500mg 24 tablets'},expect:'reject',why:'Advance vs Extra'},
 {a:{title:'Brufen 400mg 30 tablets'},b:{title:'Brufen 600mg 30 tablets'},expect:'reject',why:'strength'},
 // Beauty/fashion.
 {a:{title:"L'Oreal Paris Paradise Extatic Mascara Black"},b:{title:'ماسكرا بارادايس اكستاتك من لوريال باريس - أسود'},expect:'match',why:'brand alias with a phrase'},
 {a:{title:'Dior Sauvage Eau de Parfum 100ml'},b:{title:'Dior Sauvage Eau de Parfum 60ml'},expect:'reject',why:'100 ml vs 60 ml'},
 {a:{title:'Nike Air Force 1 07 White'},b:{title:'Adidas Superstar White'},expect:'reject',why:'brand'},
 // Tools.
 {a:{title:'Stanley 700W Percussion Hammer Drill 13mm SDH700-B5'},b:{title:'ستانلي مثقاب مطرقي بقدرة 700 واط أسود وأصفر 13 ملم SDH700-B5'},expect:'sure',why:'model code SDH700-B5'},
 {a:{title:'Stanley 700W Hammer Drill SDH700-B5'},b:{title:'Black+Decker 650W Hammer Drill HD650KIT-B5'},expect:'reject',why:'different brand and model'},

 {a:{title:'Apple iPhone 15 Plus 128GB Black'},b:{title:'Apple iPhone 15 128GB Black'},expect:'reject',why:'Plus vs base'},
 {a:{title:'سامسونج جالكسي اي 55 256 جيجا'},b:{title:'Samsung Galaxy A35 256GB'},expect:'reject',why:'A55 vs A35'},
 {a:{title:'Pampers Baby-Dry Diapers Size 4, 58 Count'},b:{title:'Pampers Baby-Dry Diapers Size 5, 58 Count'},expect:'reject',why:'diaper size 4 vs 5'},
 {a:{title:'Apple MacBook Air 13 M3 8GB RAM 256GB'},b:{title:'Apple MacBook Air 13 M3 16GB RAM 256GB'},expect:'reject',why:'RAM 8 vs 16'},
 {a:{title:'نيدو حليب بودرة 1800 جرام'},b:{title:'Nido Milk Powder 1.8kg'},expect:'match',why:'1800 g = 1.8 kg'},
 // Condition: refurbished, renewed or used stock is never the new product (Amazon and Jarir list both).
 {a:{title:'جوال ابل ايفون 15 (128 جيجابايت) - ازرق'},b:{title:'ابل ايفون 15 (128 جيجابايت) - ازرق (مجدد)'},expect:'reject',why:'renewed (Amazon) vs new'},
 {a:{title:'Apple iPhone 15 Pro 256GB'},b:{title:'منتج مجدد درجة ب ابل آيفون 15 برو، 256 جيجابايت'},expect:'reject',why:'grade B refurbished (Jarir) vs new'},
 {a:{title:'Apple iPhone 15 128GB Blue (Renewed)'},b:{title:'Apple iPhone 15 128GB Blue - Renewed'},expect:'match',why:'renewed on both sides'},
 // Live listings (Nov 2026): the eXtra title against Amazon's and Jarir's, and Panda's milk against Tamimi's.
 {a:{title:'آيفون 15، سعة 128 جيجابايت، أزرق، يدعم شبكة الجيل الخامس مع فيس تايم - النسخة العالمية',gtin:'4549995430455'},b:{title:'جوال ابل ايفون 15 (128 جيجابايت) - ازرق'},expect:'match',why:'eXtra vs Amazon.sa'},
 {a:{title:'جوال ابل ايفون 15 (128 جيجابايت) - ازرق'},b:{title:'ابل آيفون 15، 128 جيجابايت، اسود الجيل الخامس، ابل ايه 16 بايونيك'},expect:'reject',why:'Amazon blue vs Jarir black'},
 {a:{title:'المراعي حليب طازج كامل الدسم 1 لتر',gtin:'6281007120800'},b:{title:'المراعي حليب طازج كامل الدسم 1 لتر',gtin:'6281007120807'},expect:'likely',why:'Panda vs Tamimi: same words, barcodes differ in the check digit'},
 {a:{title:'المراعي حليب طازج كامل الدسم 1 لتر'},b:{title:'المراعي حليب كامل الدسم طويل الأجل 1 لتر'},expect:'reject',why:'fresh vs long-life'},
 {a:{title:'المراعي حليب طازج كامل الدسم 1 لتر'},b:{title:'المراعي حليب خالي الدسم 1 لتر'},expect:'reject',why:'full fat vs fat free (LuLu)'},
 {a:{title:'Almarai Fresh Milk Full Fat 1L'},b:{title:'Almarai Fresh Milk Low Fat 1L'},expect:'reject',why:'full vs low fat'},
 {a:{title:'المراعي حليب طازج قليل الدسم 1 لتر'},b:{title:'لوزين خبز التوست بر ٦٠٠ غرام + المراعي حليب طازج قليل الدسم ١ لتر'},expect:'reject',why:'a bread + milk bundle (Danube) is not the milk'},
 {a:{title:'المراعي حليب طازج كامل الدسم 1 لتر'},b:{title:'المراعي زبادي طازج كامل الدسم 1 كجم'},expect:'reject',why:'yogurt is not milk (LuLu)'},
 {a:{title:'Black+Decker 12V Cordless Drill LD12SP-B5'},b:{title:'بلاك +ديكر مثقاب لاسلكي 12 فولت LD12SP-B5'},expect:'match',why:'the brand written with a plus is not a bundle'},
 // Found but rejected before (Nov 2026 review): a count left out of one title, an accessory named after "with", a brand
 // outside the alias list written in Arabic, a product name in two scripts.
 {a:{title:'بانادول اكسترا 24 قرص'},b:{title:'Panadol Extra Tablets'},expect:'likely',why:'tablet count on one side only: ask, do not drop'},
 {a:{title:'سماعة ابل ايربودز برو 2 مع علبة شحن USB-C',brand:'Apple'},b:{title:'Apple AirPods Pro (2nd generation) with MagSafe Case (USB‑C)'},expect:'match',why:'a case that comes with it is not an accessory; 2nd = 2'},
 {a:{title:'سماعة ابل ايربودز برو 2',brand:'Apple'},b:{title:'Spigen case for AirPods Pro 2'},expect:'reject',why:'a case for it is an accessory'},
 {a:{title:'شاحن يوجرين نيكسود 65 واط',brand:'UGREEN'},b:{title:'UGREEN Nexode 65W USB C Charger'},expect:'match',why:'يوجرين نيكسود = UGREEN Nexode by sound'},
 {a:{title:'شاحن يوجرين نيكسود 65 واط',brand:'UGREEN'},b:{title:'Anker 65W USB C Charger'},expect:'reject',why:'another brand'},
 {a:{title:'Apple AirPods Pro 2'},b:{title:'Apple AirPods Pro 3'},expect:'reject',why:'generation 2 vs 3'},
 // Live wrong guesses (Nov 2026): another maker's "extra" pack, a case named حافظة, the next Galaxy generation.
 {a:{title:'بانادول اكسترا 24 قرص'},b:{title:'الكا-سلتزر اقراص فوارة اكسترا سترينث، 24 قطعة، عبوة من 3 قطع'},expect:'reject',why:'Alka-Seltzer is not Panadol'},
 {a:{title:'ابل ايفون 16 برو ماكس 256 جيجابايت',brand:'Apple'},b:{title:'آبل حافظة هاتف آيفون 16 برو ماكس متوافقة مع ماجسيف شفاف MA7F4ZM/A'},expect:'reject',why:'a حافظة is a case'},
 {a:{title:'سامسونج جالكسي S24 الترا 256 جيجا',brand:'Samsung'},b:{title:'سامسونج جالكسي اس 25 الترا، 256 جيجابايت، أزرق'},expect:'reject',why:'S24 vs S25'},
 {a:{title:'سامسونج جالكسي S24 الترا 256 جيجا',brand:'Samsung'},b:{title:'سامسونج جالاكسي إس24 ألترا، 5 جي، 256 جيجا، أخضر تيتانيوم'},expect:'match',why:'S24 Ultra written إس24'},
 {a:{title:'ابل ايباد اير 11 بوصة M2 128 جيجابايت',brand:'Apple'},b:{title:'واقي شاشة لجهاز ايباد اير 11 انش M4/M3/M2 من جي تيك، عبوة من قطعتين'},expect:'reject',why:'a screen protector (واقي شاشة) is an accessory'},
 {a:{title:'ابل ايباد اير 11 بوصة M2 128 جيجابايت',brand:'Apple'},b:{title:'أبل أيباد إير إم 4، واي فاي ، 11 بوصة، 128 جيجا، رمادي فلكي'},expect:'reject',why:'M2 vs M4 chip'},
 {a:{title:'المراعي حليب طازج كامل الدسم 1 لتر'},b:{title:'المراعي حليب بودرة كامل الدسم، 1.8 كجم'},expect:'reject',why:'fresh milk is not powder (litres vs kg)'},
 // Diapers and packs: "6 عبوة ضخمة" is size 6 in a big pack, a count after Pack/Count is the content, kg ranges and size words differ between stores.
 {a:{title:'Molfix حفاضات للأطفال مقاس كبير جداً 6 عبوة ضخمة',brand:'Molfix'},b:{title:'مولفيكس حفاض مقاس (6) عبوه ميجا 38 حفاض',brand:'مولفيكس'},expect:'likely',why:'Molfix size 6: the count is missing on one side, so likely'},
 {a:{title:'Molfix حفاضات للأطفال مقاس كبير جداً 6 عبوة ضخمة',brand:'Molfix'},b:{title:'مولفيكس حفاض مقاس (3) عبوه ميجا 60 حفاض',brand:'مولفيكس'},expect:'reject',why:'Molfix size 6 vs size 3'},
 {a:{title:'Huggies Extra Care Size 5 Jumbo Pack 58 Diapers',brand:'Huggies'},b:{title:'هجيز اكسترا كير مقاس 5 عبوة جامبو 58 حفاضة',brand:'هجيز'},expect:'match',why:'Huggies: Pack 58 is the content count; هجيز is Huggies'},
 {a:{title:'Huggies Extra Care Size 5 Jumbo Pack 58 Diapers',brand:'Huggies'},b:{title:'هجيز اكسترا كير مقاس 5 عبوة جامبو 44 حفاضة',brand:'هجيز'},expect:'reject',why:'Huggies 58 vs 44 diapers'},
 {a:{title:'Abu Kass Basmati Rice 5kg',brand:'Abu Kass'},b:{title:'ارز بسمتي ابو كاس 5 كجم',brand:'ابو كاس'},expect:'match',why:'a brand written in two scripts agrees by its whole name'},
 {a:{title:'Abu Kass Basmati Rice 5kg',brand:'Abu Kass'},b:{title:'ارز بسمتي ابو كاس 10 كجم',brand:'ابو كاس'},expect:'reject',why:'5 kg vs 10 kg rice'},
 {a:{title:'Pampers Premium Care Diapers Size 4, 9-14 kg, 58 count',brand:'Pampers'},b:{title:'حفاضات بامبرز بيبي دراي مقاس 4، 9-14 كجم، 58 حفاضة'},expect:'reject',why:'Premium Care is another line than Baby Dry'},
 {a:{title:'Huggies Extra Care Diapers Size 4, 66 count',brand:'Huggies'},b:{title:'حفاضات هجيز ليتل سويمرز مقاس 4، 66 حفاضة'},expect:'reject',why:'Extra Care is not Little Swimmers'},
 {a:{title:'Nivea Soft Moisturising Cream 200ml',brand:'Nivea'},b:{title:'نيفيا كريم مرطب ناعم 200 مل'},expect:'reject',why:'the English line words are kept against an Arabic title'},
 {a:{title:'قهوة باريستا للحفاظ على النكهة 1 كيلو'},b:{title:'قهوة باريستا للحفاظ على النكهة 250 جرام'},expect:'reject',why:'للحفاظ is not a diaper: 1 kg vs 250 g still differs'},
 {a:{title:'Pampers Baby Dry Size 4 Jumbo Pack 58',brand:'Pampers'},b:{title:'Pampers Baby Dry Diapers Size 4, 58 Count',brand:'Pampers'},expect:'match',why:'Jumbo Pack 58 is 58 diapers'}
];
