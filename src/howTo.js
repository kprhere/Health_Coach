// ============================================================
// howTo.js - step-by-step guide for every exercise, bundled so it works offline
// in the gym. The steps are written for this app and agree with each exercise's
// cue and common mistake in data.js.
//
// The last argument is the matching MoveKit catalogue slug, set only where the
// movement AND the equipment are the same. No match means no link: a wrong
// demo is worse than none. MoveKit's free license covers names and links, not
// its videos, posters or coaching text, so none of those may be copied here.
// Exercise data by MoveKit (https://movekit.com), licensed under CC BY 4.0.
// ============================================================
const H = (setup, steps, movekit = '') => ({ setup, steps, movekit });

export const HOW_TO = {
  // ---- Chest ----
  'Barbell Bench Press': H('Lie on a flat bench with your eyes under the bar and feet flat. Grip a little wider than your shoulders. Use safety pins or a spotter.', [
    'Pull your shoulder blades back and down, then unrack the bar over your shoulders.',
    'Breathe in and lower the bar to your lower chest, elbows about 45 degrees from your sides.',
    'Touch the chest lightly, without bouncing.',
    'Drive your feet into the floor and press up and slightly back over your shoulders, breathing out.',
  ], 'barbell-bench-press'),
  'Dumbbell Bench Press': H('Sit on a flat bench with the dumbbells on your thighs, then lie back and bring them to chest level.', [
    'Set your shoulder blades back and down, with your wrists stacked over your elbows.',
    'Press both dumbbells up until they are over your shoulders.',
    'Lower over 2-3 seconds until you feel a chest stretch, elbows about 45 degrees from your sides.',
    'To finish, bring your knees up, rest the dumbbells on your thighs and sit up.',
  ], 'dumbbell-bench-press'),
  'Incline Dumbbell Press': H('Set the bench to about 30 degrees. Sit back with the dumbbells at your upper chest and feet flat.', [
    'Keep your shoulder blades pinned to the bench and your chest up.',
    'Press up and slightly back until the dumbbells are over your shoulders.',
    'Lower slowly to the sides of your upper chest until you feel a stretch.',
  ], 'dumbbell-incline-bench-press'),
  'Incline Barbell Press': H('Set the bench to about 30 degrees under a rack. Grip just wider than your shoulders. Use safety pins or a spotter.', [
    'Set your shoulder blades back and unrack the bar over your upper chest.',
    'Lower under control to the upper chest, keeping your elbows under your wrists.',
    'Press up until your arms are straight, without shrugging your shoulders.',
  ], 'barbell-incline-bench-press'),
  'Chest Press Machine': H('Set the seat so the handles line up with the middle of your chest. Back flat on the pad, feet on the floor.', [
    'Pull your shoulder blades back against the pad.',
    'Press the handles forward until your arms are nearly straight, and squeeze your chest.',
    'Return slowly until you feel a stretch, stopping before the stack touches down.',
  ], 'machine-chest-press'),
  'Pec Deck': H('On the Life Fitness Pectoral Fly / Rear Deltoid machine, pull the top cam pins to swing both arms back into the wide Pectoral Fly start position (a comfortable chest stretch, not behind shoulder comfort). Set the seat so the handles line up with mid-chest and sit with your back flat on the pad.', [
    'Hold the handles with a slight, fixed bend in your elbows and pull your shoulder blades back against the pad.',
    'Sweep the handles together in front of your chest in a wide hugging arc and squeeze for 1 second.',
    'Open slowly until you feel a chest stretch, without letting your shoulders roll forward or the stack slam.',
  ], 'machine-pec-fly'),
  'Cable Fly': H('Set both pulleys at about chest height. Hold a handle in each hand and step forward into a staggered stance.', [
    'Lean slightly forward with a soft bend in your elbows, and keep that bend fixed.',
    'Sweep your hands together in front of your chest and squeeze.',
    'Open slowly until your hands are level with your chest, no further back.',
  ], 'cable-pec-fly'),
  'Dips': H('Support yourself on parallel bars with straight arms and your shoulders pushed down, away from your ears.', [
    'Lean your chest slightly forward and bend your knees.',
    'Lower slowly until your upper arms are about level with the floor. Stop sooner if your shoulders hurt.',
    'Press back up until your arms are straight, without swinging.',
  ], 'parralel-bar-dips'),
  'Chest-Assisted Dip': H('Choose the assistance weight (more weight makes it easier). Hold the bars, then place your knees or feet on the platform.', [
    'Lean your torso forward and let your elbows travel slightly out to work the chest.',
    'Lower until you feel a stretch across your chest.',
    'Press up and squeeze your chest at the top.',
    'Hold the bars firmly while you step off, because the platform will rise.',
  ]),

  // ---- Back ----
  'Deadlift': H('Stand with the bar over the middle of your feet, feet hip-width. Hinge down and grip just outside your legs.', [
    'Bring your shins to the bar, lift your chest and flatten your back.',
    'Take a big breath, brace your core and pull the slack out of the bar.',
    'Push the floor away, keeping the bar against your legs.',
    'Stand tall and squeeze your glutes, without leaning back.',
    'Push your hips back to lower the bar, bending your knees once it passes them.',
  ], 'barbell-deadlift'),
  'Lat Pulldown': H('Fix your thighs under the pads. Grip the bar a little wider than your shoulders, palms facing away.', [
    'Sit tall with a very slight lean back, and pull your shoulders down first.',
    'Drive your elbows down and bring the bar to your upper chest.',
    'Pause, then let the bar rise slowly until your arms are long.',
  ], 'lat-pulldown'),
  'Pull-up': H('Hang from the bar with your hands just wider than your shoulders, palms facing away.', [
    'Pull your shoulders down and brace your core so you do not swing.',
    'Drive your elbows toward your ribs until your chin clears the bar.',
    'Lower slowly to a full hang.',
  ], 'pull-ups'),
  'Assisted Pull-up': H('Choose the assistance weight (more weight makes it easier). Grip the bar, then place your knees or feet on the platform.', [
    'Start with long arms and pull your shoulders down.',
    'Drive your elbows down until your chin is over the bar.',
    'Lower slowly until your arms are straight.',
    'Hold on firmly while you step off, because the platform will rise.',
  ], 'machine-assisted-pull-up'),
  'Seated Cable Row': H('Sit with your feet on the plates, knees soft, and hold the handle with straight arms and a tall chest.', [
    'Pull your shoulder blades back, then bring the handle to your navel.',
    'Squeeze your shoulder blades together for a second.',
    'Reach forward slowly until your arms are straight, keeping your torso still.',
  ], 'machine-seated-cable-row'),
  'Chest Supported Row': H('Set the pad so your chest rests on it and you can just reach the handles with straight arms.', [
    'Keep your chest on the pad and your shoulders away from your ears.',
    'Pull your elbows back toward your hips and squeeze your shoulder blades.',
    'Lower slowly to a full stretch.',
  ]),
  'T-Bar Row': H('Straddle the bar, feet about shoulder-width. Push your hips back and grip the handles with a flat back.', [
    'Brace your core and hold your torso at the same angle for the whole set.',
    'Drive your elbows back until the handle comes to your upper stomach.',
    'Squeeze your back, then lower to straight arms without rounding.',
  ], 'machine-plate-loaded-t-bar-row'),
  'Single Arm Dumbbell Row': H('Place one hand and the same-side knee on a bench. Hold a dumbbell in the other hand, back flat.', [
    'Let the dumbbell hang under your shoulder for a long stretch.',
    'Pull your elbow back toward your hip, keeping your hips and shoulders square.',
    'Pause, lower slowly, finish the set, then change sides.',
  ], 'dumbbell-single-arm-row'),
  'Machine Row': H('Set the chest pad so your arms are straight when you hold the handles. Feet flat, chest on the pad.', [
    'Let your shoulder blades slide forward for a full stretch.',
    'Pull your elbows back and squeeze your shoulder blades.',
    'Return slowly without the stack touching down.',
  ]),
  'Straight Arm Pulldown': H('Set the pulley high with a bar or rope. Step back, hinge slightly at the hips, arms out in front.', [
    'Keep a small, fixed bend in your elbows.',
    'Sweep the bar down in an arc to your thighs using your lats.',
    'Let it rise slowly until your hands are about head height.',
  ], 'straight-arm-lat-pulldown'),
  'Face Pull': H('Set a rope at about upper-chest to face height. Hold the ends with your thumbs toward you and step back.', [
    'Pull the rope toward your forehead, leading with your elbows.',
    'Spread the ends apart and turn your thumbs back behind you.',
    'Pause for a second, then return slowly. Keep the weight light and your shoulders down.',
  ], 'machine-face-pulls'),

  // ---- Shoulders ----
  'Overhead Press': H('Set the bar at upper-chest height in the rack. Grip just outside your shoulders, then step back with feet hip-width.', [
    'Squeeze your glutes and brace so your ribs stay down.',
    'Press the bar straight up, moving your chin back to let it pass.',
    'Move your head through at the top, with the bar over the middle of your feet.',
    'Lower under control to your upper chest.',
  ], 'barbell-overhead-press'),
  'Dumbbell Shoulder Press': H('Sit with the bench nearly upright and your back supported. Hold the dumbbells at shoulder height.', [
    'Point your elbows slightly forward, not straight out to the sides.',
    'Press up until your arms are nearly straight, keeping your ribs down.',
    'Lower slowly until the dumbbells are about ear to shoulder height.',
  ]),
  'Machine Shoulder Press': H('Set the seat so the handles start at shoulder height. Back flat against the pad, feet on the floor.', [
    'Grip the handles with straight wrists, elbows slightly in front of you.',
    'Press up until your arms are nearly straight.',
    'Lower slowly to shoulder height, without resting the stack.',
  ], 'selectorized-overhead-press-machine'),
  'Arnold Press': H('Sit upright on a bench or stand tall with the dumbbells in front of your shoulders, palms facing you.', [
    'Start pressing while opening your elbows out to the sides.',
    'Turn your palms to face forward as the dumbbells pass your head.',
    'Finish with your arms nearly straight, then reverse the turn slowly on the way down.',
  ], 'arnold-press'),
  'Landmine Press': H('Fix one end of the bar in a landmine. Hold the other end at your shoulder with a staggered stance.', [
    'Lean slightly into the bar and keep your ribs down.',
    'Press up and slightly inward until your arm is straight.',
    'Lower slowly back to your shoulder. Match the reps on the other side.',
  ], 'single-arm-landmine-press'),
  'Lateral Raise': H('Stand tall with a light dumbbell in each hand at your sides and a small bend in your elbows.', [
    'Raise your arms out to the sides, leading with your elbows.',
    'Stop at shoulder height, with your little finger level with or slightly above your thumb.',
    'Pause, then lower over 2 seconds without swinging or shrugging.',
  ], 'dumbbell-lateral-raise'),
  'Cable Lateral Raise': H('Set the pulley at the bottom. Stand side-on and hold the handle in the far hand, cable running behind you.', [
    'Stand tall and keep a slight bend in your elbow.',
    'Raise your arm out to the side in a smooth arc to shoulder height.',
    'Lower slowly, keeping tension on the cable. Then change sides.',
  ], 'cable-low-single-arm-lateral-raise'),
  'Rear Delt Fly': H('Hold light dumbbells and hinge at the hips until your chest faces the floor. Back flat, knees soft.', [
    'Let the dumbbells hang under your shoulders with a slight elbow bend.',
    'Open your arms out wide, leading with your elbows, little fingers up.',
    'Pause at shoulder level and lower slowly. Do not turn it into a row.',
  ], 'dumbbell-rear-delt-fly'),
  'Reverse Pec Deck': H('On the Life Fitness Pectoral Fly / Rear Deltoid machine, pull the top cam pins to swing both arms all the way forward together into the Rear Deltoid start position. Set the seat so the handles are at shoulder height and sit facing the pad with your chest flat against it.', [
    'Hold the handles in front of you (palms facing in or down) with a slight, fixed bend in your elbows.',
    'Sweep your arms out and back in a wide arc until they line up with your shoulders—do not shrug or pull far past your torso.',
    'Squeeze your rear delts for 1 second, then return slowly without letting the stack touch down.',
  ], 'reverse-pec-deck'),

  // ---- Biceps ----
  'Barbell Curl': H('Stand with feet hip-width, holding the bar with palms up at shoulder width.', [
    'Pin your elbows to your sides and brace your core.',
    'Curl the bar toward your shoulders without rocking your body.',
    'Squeeze, then lower slowly until your arms are straight.',
  ], 'barbell-curl'),
  'Dumbbell Curl': H('Stand or sit tall with a dumbbell in each hand and your arms by your sides.', [
    'Keep your elbows still and curl up, turning your palms to face your shoulders.',
    'Squeeze hard at the top.',
    'Lower all the way down over about 2 seconds.',
  ], 'dumbbell-curl'),
  'Incline DB Curl': H('Set the bench to about 45-60 degrees. Lie back with a dumbbell in each hand and let your arms hang straight down.', [
    'Keep your shoulders back on the bench and your elbows behind your body.',
    'Curl up without letting your elbows drift forward.',
    'Lower slowly to a full stretch at the bottom.',
  ], 'dumbbell-incline-curl'),
  'Hammer Curl': H('Stand tall with a dumbbell in each hand, palms facing your body.', [
    'Keep your palms facing in and your elbows by your sides.',
    'Curl up until the dumbbells are near your shoulders.',
    'Lower slowly until your arms are straight, without swinging.',
  ], 'dumbbell-hammer-curl'),
  'Reverse Curl': H('Hold an EZ bar or straight bar with your palms facing down, hands about shoulder-width.', [
    'Pin your elbows to your sides and keep your wrists straight.',
    'Curl the bar up to about chest height.',
    'Lower slowly to straight arms. Use less weight than a normal curl.',
  ]),
  'Dumbbell Wrist Curl': H('Sit and rest your forearms on your thighs or a bench, palms up, with your wrists just past the edge.', [
    'Let the dumbbells roll down toward your fingers for a full stretch.',
    'Curl your wrists up as far as they go, moving only your hands.',
    'Pause, then lower slowly.',
  ], 'dumbbell-wrist-curl'),
  'Reverse Wrist Curl': H('Sit and rest your forearms on your thighs or a bench, palms down, with your wrists just past the edge.', [
    'Let your hands drop so the backs of your wrists stretch.',
    'Lift your knuckles up as far as they go, keeping your forearms still.',
    'Lower slowly. Use a light weight.',
  ], 'dumbbell-wrist-extension'),
  'Cable Curl': H('Set the pulley at the bottom with a bar. Stand one step back, palms up, elbows by your sides.', [
    'Curl the bar toward your shoulders without moving your elbows.',
    'Squeeze for a second at the top.',
    'Lower slowly, stopping before the stack touches down.',
  ], 'cable-bar-curl'),
  'Dual Low Pulley Curl': H('Set both pulleys at the bottom. Stand between them with a handle in each hand, palms facing forward.', [
    'Pin your elbows at your sides and stand tall.',
    'Curl both handles up and squeeze for 1 second.',
    'Lower slowly to straight arms, keeping tension on the cables.',
  ]),
  'Dual Pulley Bayesian Curl': H('Set a pulley at the bottom and face away from it. Hold the handle and step forward so your arm is slightly behind you.', [
    'Stagger your feet and keep your chest up.',
    'Curl the handle up while your elbow stays behind your body.',
    'Lower slowly until you feel a stretch in the front of your arm. Then change sides.',
  ], 'bayesian-curl'),
  'Preacher Curl': H('Set the seat so your upper arms lie flat on the pad, with your armpits near its top edge.', [
    'Grip the handles with palms up and keep your upper arms on the pad.',
    'Curl up and squeeze at the top.',
    'Lower slowly, stopping just short of fully straight arms.',
  ], 'machine-preacher-curl'),

  // ---- Triceps ----
  'Rope Pushdown': H('Attach a rope to a high pulley. Stand close, lean slightly forward and hold your elbows at your sides.', [
    'Push the rope down until your arms are straight.',
    'Spread the ends apart at the bottom and squeeze.',
    'Let the rope rise until your forearms are just above level, elbows still.',
  ], 'cable-rope-pushdown'),
  'Overhead Tricep Extension': H('Attach a rope to a cable and face away from it, holding the rope behind your head. Stagger your feet.', [
    'Point your elbows forward, close to your head, and keep your ribs down.',
    'Straighten your arms overhead and forward without moving your upper arms.',
    'Bend slowly until you feel a deep stretch in the back of your arms.',
  ], 'cable-rope-overhead-tricep-extension'),
  'Skullcrusher': H('Lie on a flat bench holding an EZ bar over your shoulders with a narrow grip.', [
    'Tilt your upper arms slightly back toward your head and keep them there.',
    'Bend only your elbows to lower the bar toward your forehead.',
    'Straighten your arms without letting your elbows flare or drift.',
  ], 'ez-bar-skullcrusher'),
  'Close Grip Bench': H('Lie on a flat bench and grip the bar at shoulder width, no narrower. Use safety pins or a spotter.', [
    'Unrack the bar over your shoulders with your shoulder blades back.',
    'Lower to your lower chest with your elbows tucked near your sides.',
    'Press up until your arms are straight.',
  ], 'barbell-close-grip-bench-press'),
  'Assisted Dip': H('Choose the assistance weight (more weight makes it easier). Hold the bars, then place your knees or feet on the platform.', [
    'Keep your torso upright and your elbows pointing back.',
    'Lower until your upper arms are about level with the floor.',
    'Press up until your arms are straight and squeeze your triceps.',
    'Hold the bars firmly while you step off, because the platform will rise.',
  ], 'assisted-dip-machine'),
  'Cable Extension': H('Attach a bar to a high pulley. Stand close with your elbows tucked at your sides.', [
    'Push the bar down until your arms are straight, moving only your forearms.',
    'Squeeze your triceps for a second.',
    'Let the bar rise slowly to about chest height.',
  ], 'cable-bar-pushdown'),
  'Life Fitness Tricep Press': H('Set the seat so your elbows are bent about 90 degrees or a little more at the start. Back against the pad, hands on the handles.', [
    'Keep your shoulders down and your elbows close to your body.',
    'Push the handles down until your arms are straight, and squeeze.',
    'Let the handles come back slowly to a full elbow bend.',
  ]),

  // ---- Quads ----
  'Back Squat': H('Set the bar at upper-chest height and the safety pins just below your lowest position. Rest the bar on your upper back, not your neck.', [
    'Step back with feet about shoulder-width and toes slightly out.',
    'Take a big breath and brace your core.',
    'Sit down between your hips, with your knees following your toes and your heels down.',
    'Go as low as you can with a flat back, then drive up through the middle of your feet.',
  ], 'barbell-squat'),
  'Front Squat': H('Rest the bar on the front of your shoulders, elbows high. Set the safety pins just below your lowest position.', [
    'Step back with feet about shoulder-width and toes slightly out.',
    'Brace, then sit straight down with your torso upright.',
    'Drive up through the middle of your feet, keeping your elbows high.',
  ], 'front-squat'),
  'Leg Press': H('Sit with your back and hips flat on the pad. Place your feet shoulder-width in the middle of the platform.', [
    'Press to take the weight, then release the safety handles.',
    'Lower until your knees are about 90 degrees, stopping before your hips lift or tuck under.',
    'Press through the middle of your feet, without slamming your knees straight.',
    'Lock the safety handles before you let go.',
  ], 'machine-leg-press'),
  'Hack Squat': H('Stand on the platform with your back and shoulders against the pads and feet shoulder-width.', [
    'Press up to take the weight and release the safety handles.',
    'Lower slowly, as deep as you can with your heels and lower back down.',
    'Push up through the middle of your feet. Lock the safety handles when you finish.',
  ], 'machine-hack-squat'),
  'Smith Squat': H('Set the bar on your upper back and place your feet slightly in front of it, shoulder-width. Set the safety stops.', [
    'Turn the bar to unlock it, and brace your core.',
    'Lower under control until your thighs are about level with the floor.',
    'Push up through the middle of your feet. Turn the bar to lock it when you finish.',
  ], 'smith-machine-squat'),
  'Leg Extension': H('Line up your knees with the machine pivot. Put the pad just above your ankles and your back against the seat.', [
    'Hold the handles and straighten your legs.',
    'Squeeze your quads for 1 second at the top.',
    'Lower over 2-3 seconds without dropping the stack.',
  ], 'machine-leg-extension'),
  'Hip Adduction': H('Sit tall with the pads against your inner thighs. Start as wide as is comfortable.', [
    'Squeeze your legs together smoothly.',
    'Pause for a second in the middle.',
    'Open slowly to a gentle stretch, without letting the stack slam.',
  ], 'machine-hip-adduction'),
  'Hip Abduction': H('Sit with the pads against the outside of your knees. Lean slightly forward from the hips.', [
    'Push your knees out as wide as you can.',
    'Pause for a second at the widest point.',
    'Return slowly, keeping your torso still.',
  ], 'machine-hip-abduction'),
  'Bulgarian Split Squat': H('Stand about two feet in front of a bench and rest the top of your back foot on it. Hold a dumbbell in each hand.', [
    'Put most of your weight on the front foot and stand tall.',
    'Lower straight down until your front thigh is about level with the floor.',
    'Push through the whole front foot, not the back leg.',
    'Finish one leg, then match the reps on the other.',
  ], 'dumbbell-bulgarian-split-squat'),
  'Walking Lunge': H('Stand tall with a dumbbell in each hand and clear space ahead.', [
    'Take a long step and lower until your back knee is just above the floor.',
    'Keep your front knee in line with your toes and your torso upright.',
    'Push through the front foot and step straight into the next lunge.',
  ], 'dumbbell-walking-lunges'),
  'Reverse Lunge': H('Stand tall with a dumbbell in each hand and feet hip-width.', [
    'Step one foot back and drop straight down.',
    'Lower until your back knee is just above the floor, weight on the front foot.',
    'Push through the front foot to stand back up.',
  ], 'dumbbell-reverse-lunge'),

  // ---- Hamstrings ----
  'Romanian Deadlift': H('Stand holding the bar at your thighs, feet hip-width and knees slightly bent.', [
    'Push your hips straight back, sliding the bar down your legs.',
    'Keep your back flat and stop when your hamstrings are fully stretched, usually just below the knee.',
    'Drive your hips forward to stand, and squeeze your glutes.',
    'Keep the same small knee bend throughout. It is a hinge, not a squat.',
  ], 'barbell-romanian-deadlift'),
  'Seated Leg Curl': H('Line up your knees with the machine pivot. Put the lower pad just above your heels and lock the thigh pad down.', [
    'Sit back firmly and hold the handles.',
    'Curl your heels down and back as far as you can, and squeeze.',
    'Return slowly until your legs are nearly straight.',
  ], 'seated-leg-curl'),
  'Lying Leg Curl': H('Lie face down with your knees just past the edge of the pad and the roller just above your heels.', [
    'Press your hips into the pad and hold the handles.',
    'Curl your heels toward your glutes and squeeze.',
    'Lower over about 3 seconds without letting your hips rise.',
  ], 'lying-leg-curl'),
  'Good Morning': H('Rest a light bar on your upper back as for a squat. Feet hip-width, knees slightly bent.', [
    'Brace, then push your hips back and let your torso tip forward with a flat back.',
    'Stop when your hamstrings are stretched or your back wants to round.',
    'Drive your hips forward to stand tall.',
  ]),
  'Hip Hinge Machine': H('Set the pads and handles so you start hinged forward with a flat back. Feet flat and knees slightly bent.', [
    'Brace your core and keep your chest up.',
    'Drive your hips forward until you stand tall, and squeeze your glutes.',
    'Push your hips back slowly until your hamstrings are stretched.',
  ]),

  // ---- Glutes ----
  'Hip Thrust': H('Sit with your upper back against a bench and a padded bar over your hips. Feet flat, about shoulder-width.', [
    'Tuck your chin and brace your core.',
    'Drive through your heels until your hips are level with your knees and shoulders.',
    'Squeeze your glutes hard at the top without arching your lower back.',
    'Lower slowly. Your shins should be upright at the top; move your feet if they are not.',
  ], 'barbell-hip-thrust'),
  'Glute Bridge': H('Lie on your back with your knees bent and feet flat, hip-width. For the loaded version, rest a padded bar on your hips.', [
    'Tuck your tailbone so your lower back is flat on the floor.',
    'Push through your heels and lift until your body is straight from shoulders to knees.',
    'Squeeze your glutes for 2 seconds, then lower slowly.',
  ], 'glute-bridge'),
  'Cable Kickback': H('Attach an ankle strap to a low pulley. Face the machine, hold it for balance and lean slightly forward.', [
    'Keep a soft bend in both knees and brace your core.',
    'Move the strapped leg back using your glute, without arching your back.',
    'Pause, then return slowly. Finish the set and change legs.',
  ], 'cable-kickback'),
  'Abductor Machine': H('Sit with the pads against the outside of your knees. Lean slightly forward from the hips.', [
    'Push your knees out as wide as you can.',
    'Hold the widest point for a second.',
    'Bring them in slowly so the pads do not slam shut.',
  ], 'machine-hip-abduction'),
  'Split Squat': H('Stand in a long stagger with a dumbbell in each hand (front foot flat or on a low plate) and your back heel lifted.', [
    'Keep your torso tall and most of your weight on the front foot.',
    'Drop straight down until your back knee is just above the floor.',
    'Push through the front foot to rise. Your feet stay in place. Then change sides.',
  ]),

  // ---- Calves ----
  'Standing Calf Raise': H('Put the balls of your feet on the platform and your shoulders under the pads. Knees straight but not locked.', [
    'Lower your heels until you feel a full calf stretch.',
    'Rise as high as you can onto your toes and pause for a second.',
    'Lower over 2 seconds, without bouncing.',
  ], 'standing-calf-raise-machine'),
  'Seated Calf Raise': H('Sit with the balls of your feet on the platform and the pad snug on your lower thighs. Release the safety catch.', [
    'Lower your heels slowly to a full stretch and pause.',
    'Push up as high as you can and squeeze.',
    'Repeat slowly. Put the safety catch back before you get up.',
  ], 'machine-seated-calf-raises'),
  'Leg Press Calf Raise': H('Sit in the leg press with the balls of your feet on the lower edge of the platform. Leave the safety handles locked in if you can.', [
    'Straighten your legs but keep a tiny bend in your knees.',
    'Let your toes come back toward you for a full stretch.',
    'Push through the balls of your feet and squeeze your calves.',
  ], 'leg-press-calf-raise'),

  // ---- Core ----
  'Cable Crunch': H('Attach a rope to a high pulley and kneel facing it. Hold the rope beside your head.', [
    'Keep your hips still and high.',
    'Curl your ribs down toward your pelvis, breathing out.',
    'Squeeze your abs, then uncurl slowly.',
  ], 'kneeling-cable-crunch'),
  'Weighted Decline Crunch': H('Hook your feet on a decline bench and lie back, holding a plate on your chest or behind your head.', [
    'Breathe out and curl your ribs toward your hips, one part of your spine at a time.',
    'Stop when your upper back is off the bench. Do not sit all the way up.',
    'Lower over 2 seconds, keeping tension in your abs.',
  ]),
  'Reverse Crunch': H('Lie on a flat bench or the floor. Hold the bench behind your head and bend your knees over your hips.', [
    'Tuck your tailbone and curl your hips up toward your ribs.',
    'Pause for a second at the top.',
    'Lower slowly until your hips touch, without swinging your legs.',
  ], 'reverse-crunch'),
  'Hanging Leg Raise': H('Hang from a bar with your arms straight and shoulders pulled down.', [
    'Tuck your pelvis under and brace so you do not swing.',
    'Raise your legs to hip height or higher, curling your hips up at the end.',
    'Lower slowly. Bend your knees to make it easier.',
  ], 'hanging-leg-raise'),
  'Lying Leg Raise': H('Lie on your back with your legs straight and your hands beside or under your hips.', [
    'Press your lower back into the floor.',
    'Raise your legs until they point at the ceiling.',
    'Lower slowly, stopping before your lower back lifts. Bend your knees if you need to.',
  ], 'lying-straight-leg-raise'),
  'Ab Wheel': H('Kneel on a mat with your hands on the wheel, under your shoulders.', [
    'Tuck your tailbone, pull your ribs down and squeeze your glutes.',
    'Roll forward slowly, only as far as you can without your hips sagging.',
    'Pull back using your abs, keeping the same body shape.',
  ]),
  'Plank': H('Rest on your forearms with your elbows under your shoulders and your legs straight behind you.', [
    'Lift your hips so your body makes a straight line from head to heels.',
    'Squeeze your glutes, pull your ribs down and keep breathing.',
    'Hold for the target time. Stop when your hips begin to sag.',
  ], 'front-plank'),
  'Side Plank': H('Lie on your side with your elbow under your shoulder and your feet stacked.', [
    'Lift your hips until your body is straight from head to feet.',
    'Keep your hips stacked and pushed up, and breathe steadily.',
    'Hold for the target time, then change sides. Bend your knees to make it easier.',
  ], 'elbow-side-plank'),
  'Pallof Press': H('Set a cable handle at chest height. Stand side-on, hold it with both hands at your chest and step away.', [
    'Stand with soft knees and brace your core.',
    'Press the handle straight out and hold for 1-2 seconds, without letting your body turn.',
    'Bring it back slowly. Finish the reps and change sides.',
  ], 'cable-pallof-press'),
  'Cable Woodchop': H('Set the pulley high. Stand side-on with your feet wide and hold the handle with both hands.', [
    'Keep your arms nearly straight and brace your core.',
    'Turn your ribs and pull the handle down across your body toward the far hip, letting the back foot pivot.',
    'Return slowly. Finish the reps and change sides.',
  ], 'standing-cable-chop'),
  'Toe Touches': H('Lie on your back with your legs straight up. Hold a light dumbbell if you want more load.', [
    'Reach your hands toward your toes by lifting your shoulder blades off the floor.',
    'Squeeze your abs for a moment at the top.',
    'Lower slowly, keeping your legs up and your neck relaxed.',
  ]),
  'Russian Twist': H('Sit with your knees bent and lean back until your abs switch on. Lift your feet if you can.', [
    'Keep your chest tall and your back long.',
    'Turn your ribs to one side, bringing your hands beside your hip.',
    'Turn to the other side under control. Count each side.',
  ], 'bodyweight-russian-twist'),
  'Scissor Kicks': H('Lie on your back with your hands under your hips and your legs straight.', [
    'Press your lower back into the floor and lift your feet a little.',
    'Cross one leg over the other in small, quick movements.',
    'Keep breathing. Raise your legs higher if your lower back starts to lift.',
  ]),
  'Cocoon Pass': H('Lie flat on your back holding a light plate or dumbbell overhead with your legs extended just off the floor.', [
    'Press your lower back into the mat and brace your core before starting.',
    'Crunch your upper back up while pulling your knees in so your hands and shins meet over your midsection.',
    'Pass the plate smoothly between your hands and knees (or tap it to your shins), then extend slowly back to the start.',
  ]),
  'Rainbows': H('Sit tall leaning slightly back (balanced or supported on your hands) with your knees bent and feet off the floor.', [
    'Keep your chest up and your shoulders away from your ears.',
    'Swing both knees up and over in a wide arc to the other side.',
    'Move slowly and keep your ribs still, then arc back.',
  ]),
  'Knee Tucks': H('Sit on a mat or the edge of a bench leaning slightly back (balanced or supported on your hands) with your legs out and feet lifted.', [
    'Pull your knees to your chest and tilt your pelvis up.',
    'Squeeze your lower abs for a moment.',
    'Straighten your legs slowly without letting your feet touch down.',
  ]),
  'Dead Bug': H('Lie on your back with your arms straight up and your knees bent 90 degrees over your hips.', [
    'Press your lower back flat to the floor and keep it there.',
    'Slowly lower one arm overhead and the opposite leg toward the floor, breathing out.',
    'Stop before your back lifts, return and change sides.',
  ], 'dead-bug'),

  // ---- Cardio / conditioning ----
  'Incline Walk': H('Stand on the side rails and clip on the safety key. Start the belt slowly, then step on.', [
    'Walk flat for 2 minutes, then raise the incline to 8-12%.',
    'Set a speed at which you can still talk in full sentences.',
    'Walk tall and let go of the rails. If you need to hold on, slow down.',
    'Lower the incline and speed for the last 2 minutes.',
  ], 'incline-treadmill-walk'),
  'Bike': H('Set the seat at hip height, so your knee stays slightly bent at the bottom of the pedal stroke.', [
    'Warm up for 3-5 minutes with light resistance.',
    'Keep a steady 70-90 turns per minute, with enough resistance that you never coast.',
    'For intervals, add resistance for the hard minute and pedal easily in the rest minute.',
    'Finish with 2-3 easy minutes.',
  ]),
  'Rowing Machine': H('Strap your feet in across the widest part. Hold the handle with straight arms, shins upright and chest tall.', [
    'Push with your legs first.',
    'When your legs are nearly straight, swing your torso back slightly, then pull the handle to your lower ribs.',
    'Return in the opposite order: arms, body, then legs.',
    'Take about twice as long to return as to pull.',
  ], 'rowing-machine-steady-state'),
  'StairMaster': H('Hold the rails while you step on, then start at a low speed.', [
    'Stand tall and place your whole foot on each step.',
    'Push through your heel to work your glutes.',
    'Touch the rails lightly for balance only. Slow down if you have to lean on them.',
  ], 'stair-climber'),
  'Elliptical': H('Hold the fixed handles while you step on, then place your feet flat on the pedals.', [
    'Stand tall and begin with light resistance.',
    'Push and pull the moving handles in time with your legs.',
    'Add enough resistance that you feel in control and are not bouncing.',
  ], 'elliptical'),
  'HIIT Sprints': H('Set the assault bike seat at hip height and warm up easily for 5 minutes.', [
    'Go hard for the work interval, pushing and pulling the handles while you drive your legs.',
    'Pedal very easily for the whole rest interval so you recover properly.',
    'Stop the session when your pace drops sharply. Cool down for 3-5 minutes.',
  ], 'assault-bike'),

  // ---- Swimming ----
  'Freestyle Drill': H('Start with one easy length. Swim in a line you can hold, face down and eyes on the bottom of the pool.', [
    'Reach one arm long in front while the other pulls back past your hip.',
    'Roll your hips and shoulders together with each stroke.',
    'Breathe to the side with one goggle still in the water.',
    'Swim slowly enough to keep every stroke smooth.',
  ]),
  'Breathing Drill': H('Use the shallow end or a lane with a wall nearby. Swim at an easy pace.', [
    'Breathe out steadily through your nose or mouth while your face is in the water.',
    'Turn your head with your body roll and take a quick breath to the side.',
    'Breathe every 3 strokes so you use both sides. Use every 2 if you feel short of air.',
    'Never do long breath holds, and stop if you feel dizzy.',
  ]),
  'Kickboard Drill': H('Hold the kickboard with your arms straight in front and your body flat on the water.', [
    'Kick from your hips with nearly straight, relaxed legs.',
    'Point your toes and keep the kicks small and quick.',
    'Keep your hips near the surface. Rest at the wall between lengths.',
  ]),
  'Easy Laps': H('Choose a comfortable stroke and a lane that suits your pace.', [
    'Swim slowly enough that your breathing stays relaxed.',
    'Take long strokes and glide off each wall.',
    'Rest 15-30 seconds between lengths when you need to. You should finish fresher than you started.',
  ]),

  // ---- Badminton ----
  'Easy Rally': H('Warm up your shoulders, ankles and calves for 5 minutes. Stand near the middle of your side.', [
    'Hold the racket loosely and stay light on your feet.',
    'Hit controlled shots to your partner and aim for long rallies.',
    'Return to the middle after each shot. Keep it easy enough to talk.',
  ]),
  'Footwork Drill': H('Start in the center of the court with your knees bent and your racket up. No shuttle is needed.', [
    'Make a small split step, then move to one corner.',
    'Reach the corner with a lunge, knee in line with your toes, and make a shadow shot.',
    'Push back to the center and repeat to the next corner.',
    'Work for 20-30 seconds, rest for the same time or longer.',
  ]),
  'Game Session': H('Warm up for 5-10 minutes with light movement, arm circles, easy lunges and a gentle rally.', [
    'Play the first game below full effort.',
    'Use a split step before each shot from your opponent, and land softly with bent knees.',
    'Drink water between games. Stop if you feel pain in your knee, ankle or shoulder.',
  ]),

  // ---- Mobility ----
  'Hip Flexor Stretch': H('Kneel on a mat with one foot in front, both knees bent about 90 degrees.', [
    'Tuck your tailbone and squeeze the glute of the back leg.',
    'Move your hips forward slightly until you feel the front of the back hip stretch.',
    'Hold and breathe slowly without arching your back. Then change sides.',
  ]),
  'Half-Kneeling Hip Flexor Stretch': H('Kneel on a mat with one foot in front, both knees bent about 90 degrees.', [
    'Tuck your tailbone and squeeze the glute of the back leg.',
    'Move your hips forward slightly until you feel the front of the back hip stretch.',
    'Hold for the target time with your ribs down, then change sides.',
  ]),
  'Hamstring Stretch': H('Stand with one heel on a low step or the floor in front of you, that leg nearly straight.', [
    'Push your hips back and lean forward with a flat back.',
    'Stop at a gentle stretch behind your thigh.',
    'Hold for about 30 seconds without bouncing. Then change sides.',
  ]),
  'Thoracic Rotation': H('Kneel on your hands and knees and place one hand behind your head.', [
    'Turn that elbow down toward the opposite arm.',
    'Breathe out and rotate it up toward the ceiling, following it with your eyes.',
    'Keep your hips still so the turn comes from your mid-back. Then change sides.',
  ], 'quadruped-thoracic-rotation'),
  'Shoulder Mobility': H('Hold a light band in front of your thighs with a wide grip and straight arms.', [
    'Raise the band slowly overhead.',
    'Continue behind you only as far as is comfortable. Widen your grip if it feels tight.',
    'Return the same way, keeping your ribs down and shoulders relaxed.',
  ]),
  'Foam Rolling': H('Place the muscle on the roller and support your weight with your hands and feet.', [
    'Roll slowly, about an inch per second.',
    'Pause for 20-30 seconds on a tight spot and breathe.',
    'Roll muscles only. Avoid your joints, neck and lower back.',
  ]),

  // ---- EOS machines ----
  'Hammer Strength Bench Press': H('Set the seat (if it adjusts) so the handles line up with your mid to lower chest. Load both sides equally.', [
    'Pull your shoulder blades back against the pad.',
    'Press both handles until your arms are nearly straight, and squeeze.',
    'Lower slowly to a full chest stretch, keeping your shoulders down.',
  ], 'hammer-strength-iso-lateral-bench-press'),
  'Hammer Strength Incline Press': H('Set the seat so the handles start level with your upper chest. Load both sides equally.', [
    'Pull your shoulder blades back and keep your chest up.',
    'Press up and slightly inward until your arms are nearly straight.',
    'Lower slowly until you feel your upper chest stretch.',
  ]),
  'Hammer Strength Iso-Lateral Decline Press': H('Load both sides equally. Set the seat (if it adjusts) so the handles line up with your lower chest. Lean back on the pad with your feet flat.', [
    'Pull your shoulder blades back and down against the pad.',
    'Press the handles down and forward until your arms are nearly straight, and squeeze your chest for 1 second.',
    'Return slowly until you feel a chest stretch, keeping your shoulders on the pad.',
    'Work both arms together, or one at a time without twisting.',
  ]),
  'Hammer Strength High Row': H('Set the seat so you can just reach the handles overhead, with your thighs or chest firmly against the pads. Load both sides equally.', [
    'Start with long arms and pull your shoulders down.',
    'Drive your elbows down and back, bringing the handles toward your lower ribs.',
    'Squeeze your lats, then let your arms rise slowly to a full stretch.',
  ], 'hammer-strength-high-row'),
  'Hammer Strength Row': H('Set the seat so the handles are about mid-chest height, with your chest on the pad. Load both sides equally.', [
    'Reach forward to a full stretch without lifting off the pad.',
    'Pull your elbows back and squeeze your shoulder blades.',
    'Return slowly to straight arms.',
  ]),
  'Hammer Strength Iso Shoulder Press': H('Set the seat so the handles start at about shoulder height. Load both sides equally.', [
    'Keep your back on the pad and your wrists straight over your elbows.',
    'Press up until your arms are nearly straight.',
    'Lower slowly to shoulder height without banging the stops.',
  ]),
  'Hammer Strength Leg Press': H('Load both sides equally. Sit with your hips and back flat on the pad and feet shoulder-width on the platform.', [
    'Press to take the weight and release the safety if there is one.',
    'Lower as deep as you can before your hips start to tuck under.',
    'Push through the middle of your feet, stopping just short of locked knees.',
    'Set the safety before you get out.',
  ]),
  'Hammer Strength Glute Drive': H('Load both sides equally. Sit with your back on the pad, the hip pad or belt across your hips and feet flat on the platform.', [
    'Tuck your chin and keep your ribs down.',
    'Drive through your heels and push your hips up until they are fully straight.',
    'Squeeze your glutes for 1 second without arching your lower back.',
    'Lower slowly to a full bend at the hips.',
  ]),
  'Hammer Strength Iso-Lateral Row': H('Set the seat so the handles are at about lower-chest height, with your chest on the pad. Load both sides equally.', [
    'Reach forward and let your shoulder blades spread.',
    'Pull your elbows back and squeeze your shoulder blades.',
    'Return slowly. Work both arms together or one at a time, without twisting.',
  ], 'hammer-strength-iso-lateral-row'),
  'Hammer Strength Iso-Lateral Low Row': H('Set the seat so your chest is firmly on the pad and you can reach the handles with straight arms. Load both sides equally.', [
    'Start from a full stretch with your chest on the pad.',
    'Pull your elbows back toward your hips and squeeze for 1 second.',
    'Return slowly without lifting your chest off the pad.',
  ]),
  'Life Fitness Abdominal': H('Set the seat so the machine pivot is level with your lower ribs. Sit back and hold the handles or rest against the pads.', [
    'Breathe out hard and curl your ribs toward your hips.',
    'Squeeze your abs for a second. Your arms only hold on.',
    'Return slowly without letting the stack touch down.',
  ], 'machine-crunch'),
  'Life Fitness Torso Rotation': H('Set the start position to a comfortable turn, not your maximum. Sit or kneel tall against the pads.', [
    'Brace, then turn from your ribs toward the other side.',
    'Pause at the end and return slowly.',
    'Finish the reps, reset the machine and repeat for the other side.',
  ], 'selectorized-torso-rotation-machine'),
  'Life Fitness Back Extension': H('Sit with your hips right back in the seat, feet on the footrest and the pad across your upper back.', [
    'Cross your arms or hold the handles, with your chin tucked.',
    'Push back smoothly until you are upright, stopping at neutral.',
    'Return forward slowly with control.',
  ], 'machine-back-extension'),
  'Hoist Rotating Crunch': H('Unlock the swivel seat. Sit back, place your legs against the pads and hold the handles.', [
    'Pull the handles down as you roll the pads up and around to one side.',
    'Breathe out and bring your ribs and hips together using your abs.',
    'Return slowly to the middle and change sides.',
  ]),
  'Hoist Oblique Crunch': H('Turn the seat so your knees point to one side and lock it if it has a lock. Sit back and hold the handles.', [
    'Breathe out and crunch your ribs down toward your hip.',
    'Squeeze the side of your waist for a second.',
    'Return slowly. Finish the reps and turn to the other side.',
  ]),
  'Ab Coaster': H('Kneel on the carriage, hold the handles and rest your forearms on the pads if there are any. Start without plates.', [
    'Keep your shoulders down and pull your knees up the track by curling your hips.',
    'Squeeze your lower abs at the top.',
    'Lower slowly without letting the carriage drop. Turn your knees to one side to work the obliques.',
  ]),
  'Arsenal Standing Lateral Raise': H('Set the pin on the weight stack behind the center post (start light—the belt-driven cam arms keep tension from the bottom). Stand tall in front of the machine with your back to the center post and your shoulders aligned with the top pivots, holding one knurled handle in each hand at your sides.', [
    'Keep a slight, fixed bend in your elbows, brace your core and pull your shoulders down away from your ears.',
    'Raise both arms out to the sides in a smooth arc, leading with your elbows, until your arms reach shoulder height.',
    'Pause for 1 second at the top without shrugging or swinging your torso.',
    'Lower slowly back toward your sides without letting the weight stack touch down. You can also work one arm at a time.',
  ]),
  'Arsenal Laying Pec Fly': H('Load both sides equally. Lie back with your shoulder blades pulled together and hold the handles with soft elbows.', [
    'Bring the handles together over your chest in a wide arc.',
    'Squeeze your chest where they meet.',
    'Open slowly to a comfortable stretch, keeping the same elbow bend.',
  ]),
  'Arsenal Squat': H('Load both sides equally. Set your shoulders and back against the pads, feet shoulder-width on the platform.', [
    'Push up to take the weight and release the safety.',
    'Sit down between your hips, knees following your toes, as deep as you can control.',
    'Push up through the middle of your feet. Set the safety when you finish.',
  ]),
  'Arsenal Inverted Leg Press': H('Load both sides equally. Settle your back and hips flat on the pad with your feet shoulder-width on the platform.', [
    'Press to take the weight and release the safety.',
    'Lower slowly through your full range, keeping your hips on the pad.',
    'Press back up without bouncing or locking your knees. Set the safety when you finish.',
  ]),
  'Life Fitness Bicep Curl': H('Set the yellow pin and increment dial on the weight stack. Use the yellow lever under the seat so your back rests against the pad and your elbows line up with the machine pivots against the side arm pads.', [
    'Sit upright with your head back and feet flat on the floor.',
    'Take the handles with palms up and keep the backs of your arms pressed softly against the side pads.',
    'Curl both handles up in a smooth arc and squeeze your biceps at the top.',
    'Lower slowly under control until your arms are nearly straight.',
  ]),
  'Life Fitness Leg Press': H('Set the seat so your knees start bent at about 90 degrees. Feet shoulder-width, back and hips flat on the pad.', [
    'Push through the middle of your feet until your legs are nearly straight.',
    'Do not lock your knees.',
    'Return slowly until just before the stack touches down.',
  ]),
  'Body Builder Standing Press': H('Set the handles at about shoulder height. Stand with your feet hip-width and hold the handles.', [
    'Squeeze your glutes and keep your ribs down.',
    'Press up until your arms are nearly straight.',
    'Lower slowly to shoulder height without leaning back.',
  ]),
};

// Object.hasOwn: a custom exercise could be named "constructor".
export const howToFor = (name) => (Object.hasOwn(HOW_TO, name) ? HOW_TO[name] : null);

export const movekitUrl = (name) => {
  const slug = howToFor(name)?.movekit;
  return slug ? `https://movekit.com/exercises/${slug}` : null;
};

// Verified talktofit-3d-exercises@v2.0.0 clip IDs (MIT License).
// Only mapped where the movement and equipment are faithful matches.
export const DEMO_3D = {
  'Barbell Bench Press': 'barbell-bench-press',
  'Dumbbell Bench Press': 'dumbbell-bench-press',
  'Incline Dumbbell Press': 'dumbbell-incline-bench-press',
  'Incline Barbell Press': 'barbell-incline-bench-press',
  'Chest Press Machine': 'machine-chest-press',
  'Pec Deck': 'machine-pec-fly',
  'Cable Fly': 'cable-pec-fly',
  'Dips': 'parallel-bar-dips',
  'Deadlift': 'barbell-deadlift',
  'Lat Pulldown': 'lat-pulldown',
  'Pull-up': 'pull-ups',
  'Assisted Pull-up': 'machine-assisted-pull-up',
  'Seated Cable Row': 'machine-seated-cable-row',
  'Chest Supported Row': 'machine-neutral-row',
  'T-Bar Row': 'machine-plate-loaded-t-bar-row',
  'Single Arm Dumbbell Row': 'dumbbell-single-arm-row',
  'Machine Row': 'machine-neutral-row',
  'Straight Arm Pulldown': 'straight-arm-lat-pulldown',
  'Face Pull': 'cable-rope-face-pulls',
  'Overhead Press': 'barbell-overhead-press',
  'Dumbbell Shoulder Press': 'dumbbell-seated-overhead-press',
  'Machine Shoulder Press': 'selectorized-overhead-press-machine',
  'Arnold Press': 'arnold-press',
  'Landmine Press': 'single-arm-landmine-press',
  'Lateral Raise': 'dumbbell-lateral-raise',
  'Cable Lateral Raise': 'cable-low-single-arm-lateral-raise',
  'Rear Delt Fly': 'dumbbell-rear-delt-fly',
  'Reverse Pec Deck': 'reverse-pec-deck',
  'Barbell Curl': 'barbell-curl',
  'Dumbbell Curl': 'dumbbell-curl',
  'Incline DB Curl': 'dumbbell-incline-curl',
  'Hammer Curl': 'dumbbell-hammer-curl',
  'Reverse Curl': 'reverse-grip-barbell-curl',
  'Dumbbell Wrist Curl': 'dumbbell-wrist-curl',
  'Reverse Wrist Curl': 'dumbbell-wrist-extension',
  'Cable Curl': 'cable-bar-curl',
  'Dual Pulley Bayesian Curl': 'bayesian-curl',
  'Preacher Curl': 'machine-preacher-curl',
  'Rope Pushdown': 'cable-rope-pushdown',
  'Overhead Tricep Extension': 'cable-rope-overhead-tricep-extension',
  'Skullcrusher': 'ez-bar-skullcrusher',
  'Close Grip Bench': 'barbell-close-grip-bench-press',
  'Cable Extension': 'cable-bar-pushdown',
  'Life Fitness Tricep Press': 'machine-dips',
  'Back Squat': 'barbell-squat',
  'Front Squat': 'front-squat',
  'Leg Press': 'machine-leg-press',
  'Hack Squat': 'machine-hack-squat',
  'Smith Squat': 'smith-machine-squat',
  'Leg Extension': 'machine-leg-extension',
  'Hip Adduction': 'machine-hip-adduction',
  'Hip Abduction': 'machine-hip-abduction',
  'Bulgarian Split Squat': 'dumbbell-bulgarian-split-squat',
  'Walking Lunge': 'dumbbell-walking-lunges',
  'Reverse Lunge': 'dumbbell-reverse-lunge',
  'Romanian Deadlift': 'barbell-romanian-deadlift',
  'Seated Leg Curl': 'seated-leg-curl',
  'Lying Leg Curl': 'lying-leg-curl',
  'Good Morning': 'good-mornings',
  'Hip Thrust': 'barbell-hip-thrust',
  'Glute Bridge': 'glute-bridge',
  'Cable Kickback': 'cable-kickback',
  'Abductor Machine': 'machine-hip-abduction',
  'Standing Calf Raise': 'standing-calf-raise-machine',
  'Seated Calf Raise': 'machine-seated-calf-raise',
  'Leg Press Calf Raise': 'calf-press',
  'Cable Crunch': 'kneeling-cable-crunch',
  'Reverse Crunch': 'reverse-crunch',
  'Hanging Leg Raise': 'hanging-leg-raise',
  'Lying Leg Raise': 'lying-straight-leg-raise',
  'Plank': 'front-plank-on-elbows',
  'Side Plank': 'elbow-side-plank',
  'Pallof Press': 'cable-pallof-press',
  'Cable Woodchop': 'standing-high-to-low-cable-chop',
  'Russian Twist': 'bodyweight-russian-twist',
  'Dead Bug': 'dead-bug',
  'Incline Walk': 'incline-treadmill-walk',
  'Bike': 'indoor-cycling-spin-bike',
  'Rowing Machine': 'steady-state-rowing-machine',
  'StairMaster': 'stair-climber',
  'Elliptical': 'elliptical',
  'HIIT Sprints': 'assault-bike',
  'Freestyle Drill': 'freestyle-swim',
  'Kickboard Drill': 'swim-kick-drill',
  'Hip Flexor Stretch': 'half-kneeling-hip-flexor-rock',
  'Half-Kneeling Hip Flexor Stretch': 'half-kneeling-hip-flexor-rock',
  'Thoracic Rotation': 'quadruped-thoracic-rotation',
  'Shoulder Mobility': 'band-shoulder-dislocates',
  'Hammer Strength Bench Press': 'machine-chest-press',
  'Hammer Strength Incline Press': 'incline-machine-chest-press',
  'Hammer Strength Iso-Lateral Decline Press': 'decline-machine-chest-press',
  'Hammer Strength High Row': 'hammer-strength-high-row',
  'Hammer Strength Row': 'hammer-strength-iso-lateral-row',
  'Hammer Strength Iso Shoulder Press': 'machine-plate-loaded-front-military-press',
  'Hammer Strength Leg Press': 'machine-leg-press',
  'Hammer Strength Glute Drive': 'machine-hip-thrust',
  'Hammer Strength Iso-Lateral Row': 'hammer-strength-iso-lateral-row',
  'Hammer Strength Iso-Lateral Low Row': 'machine-underhand-row',
  'Life Fitness Abdominal': 'machine-crunch',
  'Life Fitness Torso Rotation': 'selectorized-torso-rotation-machine',
  'Life Fitness Back Extension': 'machine-back-extension',
  'Arsenal Standing Lateral Raise': 'arsenal-standing-lateral-raise',
  'Life Fitness Leg Press': 'machine-horizontal-leg-press',
  // Newly mapped upstream TalktoFit 3D clips
  'Arsenal Squat': 'pendulum-squat-v-squat',
  'Hip Hinge Machine': 'lever-romanian-deadlift-plate-loaded',
  'Foam Rolling': 'thoracic-extension-over-foam-roller',
  'Hamstring Stretch': 'romanian-deadlift-hamstring-sweeps',
  'Easy Laps': 'breaststroke-swim',
  'Breathing Drill': 'freestyle-swim',
  'Split Squat': 'front-foot-elevated-split-squat',
  // Custom procedural 3D machines / rigs
  'Dual Low Pulley Curl': 'dual-low-pulley-curl',
  'Chest-Assisted Dip': 'assisted-dip-machine',
  'Assisted Dip': 'assisted-dip-machine',
  'Weighted Decline Crunch': 'weighted-decline-crunch',
  'Ab Wheel': 'ab-wheel-rollout',
  'Toe Touches': 'toe-touches',
  'Scissor Kicks': 'scissor-kicks',
  'Arsenal Laying Pec Fly': 'arsenal-laying-pec-fly',
  'Arsenal Inverted Leg Press': 'arsenal-inverted-leg-press',
  'Ab Coaster': 'ab-coaster',
  'Hoist Rotating Crunch': 'hoist-rotating-crunch',
  'Hoist Oblique Crunch': 'hoist-oblique-crunch',
  'Knee Tucks': 'knee-tucks',
  'Rainbows': 'rainbows',
  'Body Builder Standing Press': 'standing-machine-shoulder-press',
  'Life Fitness Bicep Curl': 'life-fitness-bicep-curl',
  'Footwork Drill': 'badminton-footwork',
};

export const demo3dFor = (name) => (Object.hasOwn(DEMO_3D, name) ? DEMO_3D[name] : null);
