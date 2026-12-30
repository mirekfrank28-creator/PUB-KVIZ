-- Serve all landmark quiz images from the MOZKOVNA site itself.
-- The Pages build downloads the source files, verifies them, converts them
-- to optimized WebP, and publishes them under assets/landmarks/.
UPDATE public.question_bank
SET image_url='assets/landmarks/'||id::text||'.webp',
    image_source_url=CASE id
      WHEN 680 THEN 'https://commons.wikimedia.org/wiki/File:Prague_-_Prague_Castle.jpg'
      WHEN 681 THEN 'https://commons.wikimedia.org/wiki/File:Prag,_Karlsbr%C3%BCcke_--_2019_--_6694.jpg'
      WHEN 682 THEN 'https://commons.wikimedia.org/wiki/File:Eiffel_Tower_01.jpg'
      WHEN 683 THEN 'https://commons.wikimedia.org/wiki/File:Colosseo_-_panoramica_-_Scuba_Beer.jpg'
      WHEN 684 THEN 'https://commons.wikimedia.org/wiki/File:Taj-Mahal.jpg'
      WHEN 685 THEN 'https://commons.wikimedia.org/wiki/File:Great_Pyramid_Giza.jpg'
      WHEN 686 THEN 'https://commons.wikimedia.org/wiki/File:Stonehenge_2007.jpg'
      WHEN 687 THEN 'https://commons.wikimedia.org/wiki/File:20210502_Great_Wall_of_China_at_Mutianyu.jpg'
      WHEN 688 THEN 'https://commons.wikimedia.org/wiki/File:Big_Ben,_London_UK.jpg'
      WHEN 689 THEN 'https://commons.wikimedia.org/wiki/File:Parthenon.jpg'
      WHEN 690 THEN 'https://commons.wikimedia.org/wiki/File:Sydney_Opera_House,NSW.jpg'
      WHEN 691 THEN 'https://commons.wikimedia.org/wiki/File:Angkor_Wat.jpg'
      ELSE image_source_url
    END
WHERE category='Památky' AND active AND id BETWEEN 680 AND 691;
