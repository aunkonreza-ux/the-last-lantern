// THE LAST LANTERN — manhua script. Each chapter is a vertical strip of panels.
// Panel: { img, r: 'w' (16:9) | 't' (3:4) | 's' (1:1), fx?, b: [[kind, who, text, pos]] }
// kind: cap (caption box) | say | shout | think | soft (whisper)    pos: tl tr bl br t b
export const CHAPTERS = [
  { id: 'prologue', title: 'Prologue', sub: 'The Night the Sun Stopped', music: 'mus_story', panels: [
    { img: 'm_fest', r: 'w', b: [['cap', '', 'Amahara. The city where every memory carries a little light.', 'tl'], ['cap', '', 'Once a year, at sunset, we let our lanterns go. Not because the memories stop mattering. Because they matter enough to carry forward.', 'b']] },
    { img: 'm_letter', r: 't', b: [['shout', 'Suzu', 'An apprenticeship! On a real cartographer\'s ship!', 'tl'], ['say', 'Suzu', 'Lands I\'ve only seen in books... I have to tell Hikari!', 'br']] },
    { img: 'm_argue', r: 'w', b: [['say', 'Hikari', 'How long will you be gone? Will you even come back? What about the house?', 'tl'], ['say', 'Suzu', 'This is my chance to see the world!', 'br'], ['say', 'Hikari', 'I gave up everything to keep you safe, Suzu. Everything.', 'tr']] },
    { img: 'm_storm', r: 't', fx: 'shake', b: [['shout', 'Suzu', 'I never asked you to give up your life for me!', 't'], ['say', 'Suzu', 'I love you, Hikari. But I don\'t want to spend my life being the reason you never lived yours.', 'b']] },
    { img: 'm_runout', r: 'w', b: [['cap', '', 'So I ran. I told myself I\'d come back once we had both calmed down.', 'tl'], ['cap', '', 'That was the last thing I ever said to her in the old world.', 'br']] },
    { img: 'm_witch', r: 't', b: [['cap', '', 'Far above the festival, someone climbed the old Bell Tower, carrying a lantern that was never meant to burn.', 'tl'], ['soft', '???', 'Just... one more evening.', 'br']] },
    { img: 'm_frozen', r: 'w', fx: 'white', b: [['cap', '', 'Every lantern turned white. The sun stopped sinking. Every clock froze at 6:17.', 'tl'], ['cap', '', 'And Amahara forgot how to become night.', 'br']] },
  ] },
  { id: 'ch1', title: 'Chapter 1', sub: 'The City That Forgot Night', music: 'mus_story', after: 'market', panels: [
    { img: 'st_pro2', r: 't', b: [['cap', '', 'There was no morning. Only the same golden evening, again and again.', 'tl'], ['think', 'Suzu', 'Hikari wasn\'t home. Her coat was gone. Her lantern was gone.', 'b']] },
    { img: 'm_echoes', r: 'w', b: [['cap', '', 'The people were still here, repeating one moment forever.', 'tl'], ['say', 'Suzu', 'Hello? Can anyone hear me? Have you seen my sister?', 'br']] },
    { img: 'm_hollow', r: 't', fx: 'shake', b: [['cap', '', 'Hollows. Memories held so tightly that nothing is left of them but the pain of being remembered.', 't'], ['cap', '', 'They hunt anything that still carries a living flame.', 'b']] },
    { img: 'm_unfinished', r: 's', b: [['cap', '', 'In our house I found a lantern Hikari had made, but never given to me.', 'tl'], ['soft', 'Suzu', '"For wherever the road takes you. May you always find your way home."', 'b']] },
    { img: 'm_unfinished', r: 's', b: [['think', 'Suzu', 'She was going to let me go. She had already decided. So why...?', 't']] },
    { img: 'm_kenta1', r: 'w', b: [['say', 'Kenta', 'Hey, courier! You\'re still moving. Like me.', 'tl'], ['say', 'Kenta', 'They say the Lantern Witch froze the city from the Bell Tower, and took the lantern-keeper with her.', 'tr'], ['shout', 'Suzu', 'Then I\'m going up there. I\'m bringing my sister home.', 'br']] },
    { img: 'm_tower', r: 't', b: [['say', 'Kenta', 'The tower\'s sealed. Relight the district lanterns first. Start at the River of Names. My grandpa is there... he won\'t leave it.', 't'], ['cap', '', 'Hikari\'s unfinished lantern flickered, and pointed at the tower.', 'b'], ['cap', '', 'I didn\'t know yet what was waiting at the top.', 'br']] },
  ] },
  { id: 'ch2', title: 'Chapter 2', sub: 'The River of Names', music: 'mus_story', after: 'canal', panels: [
    { img: 'm_tetsu', r: 'w', b: [['cap', '', 'Tetsu the ferryman has waited at this river every evening since his wife died.', 'tl'], ['say', 'Tetsu', 'There she is. Every evening. Smiling. Waiting for me.', 'br']] },
    { img: 'm_tetsu_angry', r: 't', fx: 'shake', b: [['say', 'Suzu', 'She isn\'t real, Tetsu! It\'s the Witch\'s light!', 'tl'], ['shout', 'Tetsu', 'People who have never lost anyone can\'t understand what it means to keep waiting!', 'b']] },
    { img: 'm_tetsu_mem', r: 'w', b: [['cap', '', 'Inside his lantern, I found what he had forgotten.', 'tl'], ['soft', 'Ayame', 'Promise you\'ll go and see the sea, even after I\'m gone. Don\'t let me be the last thing you ever love.', 'br']] },
    { img: 'm_tetsu_release', r: 't', fx: 'white', b: [['say', 'Tetsu', 'The people we love don\'t disappear when we stop waiting for them.', 'tl'], ['say', 'Tetsu', 'Sometimes, they\'re the reason we keep walking.', 'b'], ['cap', '', 'The river began to flow. Kenta joined the journey.', 'br']] },
    { img: 'm_witch2', r: 't', b: [['shout', 'Suzu', 'You! Witch! Give my sister back!', 'tl'], ['soft', '???', 'Go home, little courier. Everything here is safe. Nothing here ever has to leave.', 'b']] },
    { img: 'm_witch2', r: 's', b: [['think', 'Suzu', 'Why did that voice... sound so sad?', 't']] },
  ] },
  { id: 'ch3', title: 'Chapter 3', sub: 'The House of Unfinished Songs', music: 'mus_story', after: 'theatre', panels: [
    { img: 'm_miu', r: 'w', b: [['cap', '', 'In the old theatre, Miu has sung the same song ten thousand times.', 'tl'], ['say', 'Miu', 'It was Mother\'s song. If I sing anything else, I\'ll forget her.', 'br']] },
    { img: 'm_scores', r: 's', b: [['cap', '', 'Under the stage, her mother had hidden pages and pages of new music.', 't'], ['say', 'Suzu', 'Miu... she was writing songs for you. For your future. For after.', 'b']] },
    { img: 'm_miu_sing', r: 't', fx: 'white', b: [['cap', '', 'Miu sang a song neither of them had ever heard before.', 'tl'], ['cap', '', 'For the first time, the stage lit up something that wasn\'t a memory.', 'b']] },
    { img: 'm_child', r: 't', b: [['cap', '', 'In the empty seats, someone was watching.', 'tl'], ['think', 'Suzu', 'That\'s... me? When I was seven?', 'b'], ['cap', '', 'She never said a word. She just looked at me, and vanished.', 'br']] },
  ] },
  { id: 'ch4', title: 'Chapter 4', sub: 'The Girl Who Looked Like Suzu', music: 'mus_hikari', after: 'windows', panels: [
    { img: 'm_win_rain', r: 'w', b: [['cap', '', 'Every window in the district held a moment. Some I remembered.', 'tl'], ['cap', '', 'Hikari, sixteen, carrying me home through the rain the week Mother died.', 'br']] },
    { img: 'm_win_late', r: 'w', b: [['cap', '', 'Some I never knew. She worked until dawn, every night, so that I could have everything.', 'b']] },
    { img: 'm_win_letter', r: 't', b: [['cap', '', 'An acceptance letter. From the cartography academy beyond the sea.', 'tl'], ['think', 'Suzu', 'Hikari wanted to draw maps? She gave it up... and never told me.', 'b'], ['think', 'Suzu', 'She turned everything she lost into a debt I never knew I owed.', 'br']] },
    { img: 'm_child_lead', r: 't', b: [['cap', '', 'The little girl took my hand, and led me home. To the lantern workshop.', 'b']] },
    { img: 'm_reveal', r: 't', fx: 'shake', b: [['soft', '???', 'You shouldn\'t have come this far, Suzu.', 'tl'], ['shout', 'Suzu', '...Hikari?! It was you? All this time?!', 'b']] },
    { img: 'm_reveal', r: 's', b: [['say', 'Hikari', 'Look at her, Suzu. She held my hand. She said she\'d never leave me. I kept her safe. I kept all of her.', 't'], ['think', 'Suzu', 'She didn\'t want to save me. She wanted to keep the little girl who could never leave.', 'b']] },
    { img: 'm_journal', r: 's', b: [['cap', 'Mother\'s journal', 'The Last Lantern keeps a moment alive by feeding on tomorrow. The longer it burns, the less future remains.', 't'], ['cap', 'Mother\'s journal', 'That is why I never finished it. However painful life becomes, tomorrow must stay possible.', 'b']] },
    { img: 'st_truth', r: 't', b: [['cap', '', 'The Bell Tower\'s seal was broken. The lantern was almost out of tomorrows.', 'tl'], ['shout', 'Suzu', 'Hold on, Hikari. I\'m not here to fight you. I\'m here to bring you back.', 'b']] },
  ] },
  { id: 'ch5', title: 'Chapter 5', sub: 'The Sister Behind the Light', music: 'mus_hikari', mid: 'spire', panels: [
    { img: 'm_top', r: 'w', b: [['say', 'Hikari', 'I knew you\'d come back. Now we can go home. Another festival. Everything just like before.', 'tl'], ['say', 'Suzu', 'The whole city is suffering, Hikari!', 'br'], ['say', 'Hikari', 'Nobody has to get hurt anymore. Nobody ever has to leave.', 'tr']] },
    { img: 'm_cry', r: 't', b: [['say', 'Suzu', 'I missed you too. Every day.', 'tl'], ['say', 'Suzu', 'But I never wanted to live in yesterday.', 'tr'], ['say', 'Hikari', 'I was sixteen. I didn\'t know how to be a mother, or a sister, or even a grown-up. But you needed me.', 'b']] },
    { img: 'm_cry', r: 's', b: [['say', 'Hikari', 'Being needed was the only reason I got up in the morning.', 't'], ['soft', 'Hikari', 'I thought that if you left... there would be nothing left of me.', 'b']] },
    { img: 'm_hands', r: 's', b: [['say', 'Suzu', 'You were my home, Hikari. But you were never supposed to be my entire world.', 'b']] },
    { img: 'm_warden', r: 't', fx: 'shake', b: [['cap', '', 'The lantern had almost burned through its final wick. Every Hollow in Amahara answered its call.', 'tl'], ['shout', 'Hikari', 'I can\'t stop it! Stay back, Suzu!', 'b']] },
  ] },
  { id: 'ending', title: 'Final Chapter', sub: 'The First Morning', music: 'mus_sunrise', after: 'spire', panels: [
    { img: 'm_extinguish', r: 't', b: [['soft', 'Hikari', 'Will you come back?', 'tl'], ['say', 'Suzu', 'I can\'t promise every day will be the same. I can\'t promise I won\'t change.', 'tr'], ['say', 'Suzu', 'But I will never lie to you about why I\'m leaving.', 'b']] },
    { img: 'm_extinguish', r: 's', b: [['cap', '', 'Hikari smiled. Not like someone who had stopped hurting. Like someone who had decided to live anyway.', 't'], ['cap', '', 'Together, we put out the Last Lantern.', 'b']] },
    { img: 'm_dark', r: 'w', fx: 'dark', b: [['cap', '', 'For a moment, the whole world went black.', 'tl'], ['cap', '', 'Then night fell over Amahara for the first time in forever. The stars came out. The river moved. The clocks began again.', 'br']] },
    { img: 'm_sunrise', r: 'w', fx: 'white', b: [['cap', '', 'And beyond the horizon, the first morning began.', 'b']] },
  ] },
  { id: 'epilogue', title: 'Epilogue', sub: 'A Light That Does Not Hold You', music: 'mus_sunrise', after: 'ending', panels: [
    { img: 'm_months', r: 'w', b: [['cap', '', 'Months passed. Amahara is rebuilding. Some found their old lives again. Some needed new ones.', 'tl'], ['cap', '', 'Tetsu doesn\'t wait by the river anymore. Miu\'s new songs fill the theatre.', 'br']] },
    { img: 'm_maps', r: 't', b: [['cap', '', 'Hikari reopened the workshop. She doesn\'t carry everyone anymore.', 'tl'], ['cap', '', 'For the first time in years, she is drawing maps.', 'b']] },
    { img: 'm_harbour', r: 'w', b: [['say', 'Hikari', 'For wherever the road takes you. May you always find your way home.', 'tl'], ['cap', '', 'This time, the lantern was finished.', 'br']] },
    { img: 'm_ship', r: 'w', b: [['cap', '', 'For a moment, the old fear came back.', 'tl'], ['cap', '', 'But she didn\'t light the Last Lantern. She turned around, and walked home.', 'br']] },
    { img: 'm_lantern_eve', r: 't', b: [['cap', 'Hikari', 'I used to think love meant keeping a light burning until the person you loved came home.', 'tl'], ['cap', 'Hikari', 'But a light isn\'t meant to keep someone beside you.', 't'], ['cap', 'Hikari', 'It\'s meant to remind them that somewhere, however far they go, there will always be a place where they are loved.', 'b']] },
  ] },
];

// Optional memories: unlocked by collecting all 3 memory fragments in a district.
export const MEMORIES = [
  { id: 'mem_market', stage: 'market', title: 'Memory · The First Lantern', music: 'mus_story', panels: [
    { img: 'st_pro1', r: 't', b: [['say', 'Hikari', 'As long as one light is still burning, nobody is ever really gone.', 'tl'], ['say', 'Suzu', 'Then I\'ll keep them burning forever, so you never go anywhere!', 'b'], ['cap', '', 'I was six. I didn\'t know yet that she took every word of it to heart.', 'br']] } ] },
  { id: 'mem_canal', stage: 'canal', title: 'Memory · Thunder', music: 'mus_story', panels: [
    { img: 'mem_thunder', r: 't', b: [['soft', 'Suzu', 'Hikari... is the thunder going to take you away too?', 'tl'], ['say', 'Hikari', 'Never. I\'ll be right here until you fall asleep. And when you wake up.', 'b']] } ] },
  { id: 'mem_theatre', stage: 'theatre', title: 'Memory · The Rice Incident', music: 'mus_story', panels: [
    { img: 'mem_rice', r: 'w', b: [['shout', 'Hikari', 'It\'s not burnt! It\'s... extra crispy!', 'tl'], ['say', 'Suzu', 'Hikari, it\'s on fire!', 'br'], ['cap', '', 'We ate plain bread that night, and laughed until we cried.', 'b']] } ] },
  { id: 'mem_windows', stage: 'windows', title: 'Memory · The Treasure Map', music: 'mus_story', panels: [
    { img: 'mem_map', r: 's', b: [['say', 'Suzu', 'I drew you a map! So you can go anywhere and still find the way home!', 't'], ['cap', '', 'She pinned it above her desk. It was still there, twelve years later.', 'b']] } ] },
  { id: 'mem_spire', stage: 'spire', title: 'Memory · Mother\'s Last Festival', music: 'mus_hikari', panels: [
    { img: 'mem_festival', r: 'w', b: [['say', 'Mother', 'A lantern isn\'t meant to hold anyone forever, my loves.', 'tl'], ['say', 'Mother', 'It\'s meant to help them find their way through the dark.', 'br']] } ] },
];
