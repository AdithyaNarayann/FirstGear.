from datetime import date, time
from decimal import Decimal

from sqlalchemy import func, select

from app.cli.seed_courses import seed_courses
from app.core.security import hash_password
from app.db import models as _all_models  # noqa: F401
from app.db.session import SessionLocal
from app.modules.assessments.models import (
    Question,
    QuestionCategory,
    QuestionDifficulty,
)
from app.modules.fleet.models import (
    FuelType,
    TransmissionType,
    Vehicle,
    VehicleAvailabilityStatus,
)
from app.modules.identity.models import User, UserRole
from app.modules.instructors.models import (
    CompensationModel,
    EmploymentStatus,
    Instructor,
    InstructorGender,
    InstructorVehicleCategory,
    VehicleCategory,
)
from app.modules.lessons.models import DrivingSkill
from app.modules.scheduling.models import Classroom, InstructorShift, ShiftType

DRIVING_SKILLS = [
    ("STEERING", "Steering Control", "vehicle_control"),
    ("CLUTCH", "Clutch Control", "vehicle_control"),
    ("BRAKING", "Braking & Stopping", "vehicle_control"),
    ("GEARS", "Gear Shifting", "vehicle_control"),
    ("HILL_START", "Hill Start", "manoeuvres"),
    ("REVERSE_PARKING", "Reverse Parking", "manoeuvres"),
    ("PARKING", "Parallel & Bay Parking", "manoeuvres"),
    ("TRAFFIC_AWARENESS", "Traffic Awareness", "safety"),
    ("ROAD_SIGNS", "Road Signs Recognition", "traffic_rules"),
    ("LANE_DISCIPLINE", "Lane Discipline", "traffic_rules"),
]

QUESTION_CATEGORIES = [
    ("ROAD_SIGNS", "Road Signs", "Mandatory, cautionary, and informatory road signs"),
    ("TRAFFIC_RULES", "Traffic Rules", "Motor Vehicles Act rules and right-of-way"),
    ("DRIVING_KNOWLEDGE", "Driving Knowledge", "Safe vehicle handling and emergency protocols"),
]

SAMPLE_QUESTIONS = [
    {
        "category_code": "ROAD_SIGNS",
        "prompt": "What does a red octagonal road sign indicate?",
        "options": [
            {"key": "A", "text": "Give way"},
            {"key": "B", "text": "Stop completely before the stop line"},
            {"key": "C", "text": "No parking zone"},
            {"key": "D", "text": "Speed limit 40 km/h"},
        ],
        "correct_option": "B",
        "explanation": "An octagonal red sign universally means STOP.",
        "difficulty": QuestionDifficulty.EASY,
    },
    {
        "category_code": "ROAD_SIGNS",
        "prompt": "A triangular sign with a red border represents which category of road sign?",
        "options": [
            {"key": "A", "text": "Cautionary / Warning sign"},
            {"key": "B", "text": "Informatory sign"},
            {"key": "C", "text": "Mandatory sign"},
            {"key": "D", "text": "Toll gate ahead"},
        ],
        "correct_option": "A",
        "explanation": "Triangular signs with red borders warn drivers of hazards ahead.",
        "difficulty": QuestionDifficulty.MEDIUM,
    },
    {
        "category_code": "TRAFFIC_RULES",
        "prompt": "What is the minimum validity wait period after receiving a Learner's Licence before taking the Driving Licence test?",
        "options": [
            {"key": "A", "text": "7 days"},
            {"key": "B", "text": "15 days"},
            {"key": "C", "text": "30 days"},
            {"key": "D", "text": "90 days"},
        ],
        "correct_option": "C",
        "explanation": "Under Central Motor Vehicle Rules, a learner must hold a valid LL for at least 30 days.",
        "difficulty": QuestionDifficulty.EASY,
    },
    {
        "category_code": "TRAFFIC_RULES",
        "prompt": "How long is an Indian Learner's Licence valid from the date of issue?",
        "options": [
            {"key": "A", "text": "3 months"},
            {"key": "B", "text": "6 months"},
            {"key": "C", "text": "1 year"},
            {"key": "D", "text": "5 years"},
        ],
        "correct_option": "B",
        "explanation": "A Learner's Licence is valid for six months from issue.",
        "difficulty": QuestionDifficulty.EASY,
    },
    {
        "category_code": "TRAFFIC_RULES",
        "prompt": "When approaching a roundabout, which vehicles have the right of way?",
        "options": [
            {"key": "A", "text": "Vehicles entering from the left"},
            {"key": "B", "text": "Vehicles already inside the roundabout"},
            {"key": "C", "text": "Heavy commercial vehicles"},
            {"key": "D", "text": "Two-wheelers only"},
        ],
        "correct_option": "B",
        "explanation": "Traffic already circulating inside the roundabout has right of way.",
        "difficulty": QuestionDifficulty.MEDIUM,
    },
    {
        "category_code": "DRIVING_KNOWLEDGE",
        "prompt": "When starting a manual car uphill without rolling backward, which pedal technique is recommended?",
        "options": [
            {"key": "A", "text": "Hold the foot brake and shift straight to third gear"},
            {"key": "B", "text": "Use the handbrake and smoothly reach the clutch biting point before releasing"},
            {"key": "C", "text": "Press accelerator fully with clutch depressed"},
            {"key": "D", "text": "Turn off the engine before shifting"},
        ],
        "correct_option": "B",
        "explanation": "Combining the parking brake with clutch biting point prevents rollback on gradients.",
        "difficulty": QuestionDifficulty.MEDIUM,
    },
    {
        "category_code": "DRIVING_KNOWLEDGE",
        "prompt": "Before changing lanes on a multi-lane road, you should follow which sequence?",
        "options": [
            {"key": "A", "text": "Steer sharply then honk"},
            {"key": "B", "text": "Mirrors, signal, check blind spot, then manoeuvre safely"},
            {"key": "C", "text": "Accelerate without signalling"},
            {"key": "D", "text": "Switch on hazard lights"},
        ],
        "correct_option": "B",
        "explanation": "MSM (Mirror-Signal-Manoeuvre) plus blind-spot check ensures safe lane changes.",
        "difficulty": QuestionDifficulty.EASY,
    },
    {
        "category_code": "ROAD_SIGNS",
        "prompt": "What does an inverted triangular road sign with a red border indicate?",
        "options": [
            {"key": "A", "text": "Compulsory left turn"},
            {"key": "B", "text": "Give way to traffic on the major road ahead"},
            {"key": "C", "text": "Dead end road"},
            {"key": "D", "text": "Overtaking prohibited"},
        ],
        "correct_option": "B",
        "explanation": "An inverted triangle is the mandatory GIVE WAY / YIELD sign.",
        "difficulty": QuestionDifficulty.EASY,
    },
    {
        "category_code": "ROAD_SIGNS",
        "prompt": "A circular road sign with a blue background and white straight-ahead arrow indicates:",
        "options": [
            {"key": "A", "text": "Compulsory ahead only"},
            {"key": "B", "text": "One-way traffic exit only"},
            {"key": "C", "text": "Speed breaker ahead"},
            {"key": "D", "text": "Parking permitted"},
        ],
        "correct_option": "A",
        "explanation": "Circular blue signs with white arrows represent mandatory direction instructions.",
        "difficulty": QuestionDifficulty.EASY,
    },
    {
        "category_code": "ROAD_SIGNS",
        "prompt": "What does a circular sign with a red border, red diagonal bar, and a horn symbol mean?",
        "options": [
            {"key": "A", "text": "Sound horn continuously"},
            {"key": "B", "text": "Horn prohibited (silent zone)"},
            {"key": "C", "text": "School zone ahead"},
            {"key": "D", "text": "Emergency vehicle lane"},
        ],
        "correct_option": "B",
        "explanation": "This prohibitory sign forbids unnecessary honking near hospitals, courts, and schools.",
        "difficulty": QuestionDifficulty.EASY,
    },
    {
        "category_code": "ROAD_SIGNS",
        "prompt": "A circular sign with a red circle and a blue interior crossed once by a red diagonal line indicates:",
        "options": [
            {"key": "A", "text": "No stopping or standing at any time"},
            {"key": "B", "text": "No parking permitted"},
            {"key": "C", "text": "No entry"},
            {"key": "D", "text": "No left turn"},
        ],
        "correct_option": "B",
        "explanation": "A single diagonal bar on blue circle indicates No Parking; a cross (X) indicates No Stopping/Standing.",
        "difficulty": QuestionDifficulty.MEDIUM,
    },
    {
        "category_code": "ROAD_SIGNS",
        "prompt": "A square or rectangular blue road sign typically conveys which type of message?",
        "options": [
            {"key": "A", "text": "Informatory guidance such as hospital, fuel, or parking"},
            {"key": "B", "text": "Mandatory stop"},
            {"key": "C", "text": "No overtaking zone"},
            {"key": "D", "text": "Steep descent hazard"},
        ],
        "correct_option": "A",
        "explanation": "Blue rectangular signs are informatory signs providing facility or route guidance.",
        "difficulty": QuestionDifficulty.EASY,
    },
    {
        "category_code": "ROAD_SIGNS",
        "prompt": "What does a flashing amber traffic signal at a junction instruct you to do?",
        "options": [
            {"key": "A", "text": "Speed up to clear the intersection"},
            {"key": "B", "text": "Slow down, check cross-traffic carefully, and proceed with caution"},
            {"key": "C", "text": "Park on the left edge"},
            {"key": "D", "text": "Reverse out of the junction"},
        ],
        "correct_option": "B",
        "explanation": "Flashing amber signals warn drivers to slow down and cross cautiously.",
        "difficulty": QuestionDifficulty.EASY,
    },
    {
        "category_code": "ROAD_SIGNS",
        "prompt": "A warning sign showing a zigzag bend in a red-bordered triangle alerts drivers to:",
        "options": [
            {"key": "A", "text": "Slippery surface only"},
            {"key": "B", "text": "A series of sharp curves ahead requiring reduced speed"},
            {"key": "C", "text": "Railway crossing ahead"},
            {"key": "D", "text": "Roundabout exit"},
        ],
        "correct_option": "B",
        "explanation": "Zigzag arrows warn of consecutive bends; reduce speed and stay in your lane.",
        "difficulty": QuestionDifficulty.MEDIUM,
    },
    {
        "category_code": "TRAFFIC_RULES",
        "prompt": "On a two-way Indian road without lane dividers, which side must you keep your vehicle on?",
        "options": [
            {"key": "A", "text": "Left side of the road"},
            {"key": "B", "text": "Right side of the road"},
            {"key": "C", "text": "Centre line"},
            {"key": "D", "text": "Shoulder lane"},
        ],
        "correct_option": "A",
        "explanation": "Traffic in India drives on the left side of the carriageway.",
        "difficulty": QuestionDifficulty.EASY,
    },
    {
        "category_code": "TRAFFIC_RULES",
        "prompt": "When an ambulance or fire brigade approaches with siren and flashing lights active, you must:",
        "options": [
            {"key": "A", "text": "Maintain speed ahead of it"},
            {"key": "B", "text": "Safely pull toward the left edge and yield clear passage immediately"},
            {"key": "C", "text": "Follow closely behind in its slipstream"},
            {"key": "D", "text": "Stop in the middle of the lane"},
        ],
        "correct_option": "B",
        "explanation": "Obstruction of emergency vehicles is an offence; drivers must yield left safely.",
        "difficulty": QuestionDifficulty.EASY,
    },
    {
        "category_code": "TRAFFIC_RULES",
        "prompt": "When overtaking another moving vehicle on a normal undivided road, which side should you overtake from?",
        "options": [
            {"key": "A", "text": "Left side"},
            {"key": "B", "text": "Right side"},
            {"key": "C", "text": "Either shoulder"},
            {"key": "D", "text": "Across solid double yellow lines"},
        ],
        "correct_option": "B",
        "explanation": "Overtaking should normally be done from the right when clear and legally permitted.",
        "difficulty": QuestionDifficulty.EASY,
    },
    {
        "category_code": "TRAFFIC_RULES",
        "prompt": "What does a continuous solid white or double yellow line in the middle of the road mean?",
        "options": [
            {"key": "A", "text": "Overtake whenever traffic is light"},
            {"key": "B", "text": "Do not cross the line to overtake or turn unless entering a permitted side road"},
            {"key": "C", "text": "Dedicated two-wheeler lane"},
            {"key": "D", "text": "Bus parking zone"},
        ],
        "correct_option": "B",
        "explanation": "Solid centre markings prohibit crossing for overtaking.",
        "difficulty": QuestionDifficulty.MEDIUM,
    },
    {
        "category_code": "TRAFFIC_RULES",
        "prompt": "Which pedestrians have priority at an unsignalised zebra crossing?",
        "options": [
            {"key": "A", "text": "Vehicles turning left"},
            {"key": "B", "text": "Pedestrians crossing or waiting to cross"},
            {"key": "C", "text": "Commercial delivery vans"},
            {"key": "D", "text": "Motorcycles overtaking"},
        ],
        "correct_option": "B",
        "explanation": "Drivers must slow down, stop before the stop line, and yield to pedestrians on zebra crossings.",
        "difficulty": QuestionDifficulty.EASY,
    },
    {
        "category_code": "TRAFFIC_RULES",
        "prompt": "Driving while displaying an 'L' plate as a Learner's Licence holder is only legal when:",
        "options": [
            {"key": "A", "text": "Travelling alone after midnight"},
            {"key": "B", "text": "Accompanied by a permanent licence holder seated beside you able to control/instruct"},
            {"key": "C", "text": "Only inside private parking lots"},
            {"key": "D", "text": "Above 80 km/h on highways"},
        ],
        "correct_option": "B",
        "explanation": "A four-wheeler learner must be accompanied by an instructor holding a valid driving licence.",
        "difficulty": QuestionDifficulty.MEDIUM,
    },
    {
        "category_code": "TRAFFIC_RULES",
        "prompt": "What is the minimum legal third-party requirement to drive any motor vehicle on public roads in India?",
        "options": [
            {"key": "A", "text": "Vehicle service booklet only"},
            {"key": "B", "text": "Valid Driving Licence, Registration Certificate (RC), Insurance, and active PUC certificate"},
            {"key": "C", "text": "Only dealer invoice"},
            {"key": "D", "text": "Only toll pass"},
        ],
        "correct_option": "B",
        "explanation": "Valid licence, RC, valid motor insurance, and PUC are mandatory public road documents.",
        "difficulty": QuestionDifficulty.EASY,
    },
    {
        "category_code": "DRIVING_KNOWLEDGE",
        "prompt": "Why should you maintain at least a 2-to-3 second following distance behind the vehicle ahead?",
        "options": [
            {"key": "A", "text": "To let tailgaters squeeze in"},
            {"key": "B", "text": "To provide safe perception and braking distance in sudden stops or wet roads"},
            {"key": "C", "text": "To reduce fuel gauge accuracy"},
            {"key": "D", "text": "To stay in higher gear permanently"},
        ],
        "correct_option": "B",
        "explanation": "Adequate following distance gives reaction time and stopping distance without harsh braking.",
        "difficulty": QuestionDifficulty.EASY,
    },
    {
        "category_code": "DRIVING_KNOWLEDGE",
        "prompt": "During heavy rain or waterlogged stretches, you should:",
        "options": [
            {"key": "A", "text": "Accelerate to cross quickly"},
            {"key": "B", "text": "Slow down to prevent hydroplaning, maintain steady throttle in lower gear, and test brakes lightly afterward"},
            {"key": "C", "text": "Switch off headlamps completely"},
            {"key": "D", "text": "Coast in neutral gear"},
        ],
        "correct_option": "B",
        "explanation": "Lower speeds avoid tyre hydroplaning; gently drying wet brake pads restores stopping efficiency.",
        "difficulty": QuestionDifficulty.MEDIUM,
    },
    {
        "category_code": "DRIVING_KNOWLEDGE",
        "prompt": "When driving at night and meeting an oncoming vehicle, you should switch your headlights to:",
        "options": [
            {"key": "A", "text": "High beam"},
            {"key": "B", "text": "Low (dipped) beam"},
            {"key": "C", "text": "Parking lights only"},
            {"key": "D", "text": "Off until it passes"},
        ],
        "correct_option": "B",
        "explanation": "Using dipped low beam prevents dazzling oncoming drivers.",
        "difficulty": QuestionDifficulty.EASY,
    },
    {
        "category_code": "DRIVING_KNOWLEDGE",
        "prompt": "What should you NEVER do when descending a long steep hill in a manual car?",
        "options": [
            {"key": "A", "text": "Use engine braking in a lower gear"},
            {"key": "B", "text": "Shift to neutral and coast while riding only the foot brake"},
            {"key": "C", "text": "Keep both hands on the steering wheel"},
            {"key": "D", "text": "Watch mirrors regularly"},
        ],
        "correct_option": "B",
        "explanation": "Coasting in neutral loses engine braking and can overheat and fade service brakes.",
        "difficulty": QuestionDifficulty.MEDIUM,
    },
    {
        "category_code": "DRIVING_KNOWLEDGE",
        "prompt": "How should you position your hands on the steering wheel for optimal control and airbag safety?",
        "options": [
            {"key": "A", "text": "9 and 3 o'clock (or 10 and 2) on the outer rim"},
            {"key": "B", "text": "One hand across the horn pad at 12 o'clock"},
            {"key": "C", "text": "Hands resting on the lower inner spokes"},
            {"key": "D", "text": "Both hands at 6 o'clock"},
        ],
        "correct_option": "A",
        "explanation": "Holding the outer rim at 9-and-3 gives smooth steering travel without blocking airbag deployment.",
        "difficulty": QuestionDifficulty.EASY,
    },
    {
        "category_code": "DRIVING_KNOWLEDGE",
        "prompt": "Before moving off from a kerbside parallel park, checking your shoulder blind spot is critical because:",
        "options": [
            {"key": "A", "text": "Door and centre mirrors cannot display vehicles or two-wheelers immediately beside your rear quarter"},
            {"key": "B", "text": "It resets the gear lever"},
            {"key": "C", "text": "It activates ABS"},
            {"key": "D", "text": "Side indicators work only after turning your head"},
        ],
        "correct_option": "A",
        "explanation": "Mirrors leave blind zones adjacent to the C-pillar; a quick shoulder check avoids side-swipe collisions.",
        "difficulty": QuestionDifficulty.MEDIUM,
    },
    {
        "category_code": "DRIVING_KNOWLEDGE",
        "prompt": "On a vehicle equipped with ABS (Anti-lock Braking System), during an emergency panic stop you should:",
        "options": [
            {"key": "A", "text": "Pump the brake pedal rapidly off and on"},
            {"key": "B", "text": "Apply firm continuous pressure on the brake pedal while steering cleanly away from hazards"},
            {"key": "C", "text": "Pull the parking brake immediately at high speed"},
            {"key": "D", "text": "Release the brake if the pedal vibrates"},
        ],
        "correct_option": "B",
        "explanation": "ABS modulates brake pressure automatically (causing pedal pulsation); keep firm continuous pressure.",
        "difficulty": QuestionDifficulty.HARD,
    },
]

DEMO_CLASSROOMS = [
    {
        "code": "FG-ROOM-01",
        "name": "Road Signs & Safety Classroom",
        "capacity": 12,
        "location": "Floor 1, Pune Flagship",
        "notes": "Main theory briefing classroom with road sign models and projector.",
    },
    {
        "code": "FG-ROOM-02",
        "name": "RTO Rules Briefing Hall",
        "capacity": 8,
        "location": "Floor 1, Pune Flagship",
        "notes": "Secondary theory classroom and simulator pre-briefing bay.",
    },
]

DEMO_INSTRUCTORS = [
    {
        "email": "anita.sharma@firstgear.com",
        "employee_code": "FG-INS-001",
        "full_name": "Anita Sharma",
        "phone": "9822001001",
        "gender": InstructorGender.FEMALE,
        "licence_number": "MH12-2016-0001122",
        "licence_expiry": date(2032, 5, 20),
        "experience_years": 8,
        "joining_date": date(2022, 4, 1),
        "compensation_model": CompensationModel.HOURLY,
        "compensation_rate": Decimal("350.00"),
        "categories": [VehicleCategory.DUAL_CONTROL_CAR, VehicleCategory.SIMULATOR, VehicleCategory.OTHER],
        "shift_type": ShiftType.MORNING,
        "shift_start": time(6, 0),
        "shift_end": time(13, 0),
    },
    {
        "email": "rajesh.kulkarni@firstgear.com",
        "employee_code": "FG-INS-002",
        "full_name": "Rajesh Kulkarni",
        "phone": "9822001002",
        "gender": InstructorGender.MALE,
        "licence_number": "MH12-2014-0003344",
        "licence_expiry": date(2031, 8, 15),
        "experience_years": 11,
        "joining_date": date(2020, 1, 10),
        "compensation_model": CompensationModel.HOURLY,
        "compensation_rate": Decimal("380.00"),
        "categories": [VehicleCategory.DUAL_CONTROL_CAR, VehicleCategory.SCOOTER],
        "shift_type": ShiftType.MORNING,
        "shift_start": time(6, 0),
        "shift_end": time(13, 0),
    },
    {
        "email": "priya.deshmukh@firstgear.com",
        "employee_code": "FG-INS-003",
        "full_name": "Priya Deshmukh",
        "phone": "9822001003",
        "gender": InstructorGender.FEMALE,
        "licence_number": "MH12-2018-0005566",
        "licence_expiry": date(2034, 3, 10),
        "experience_years": 6,
        "joining_date": date(2023, 6, 15),
        "compensation_model": CompensationModel.PER_LESSON,
        "compensation_rate": Decimal("250.00"),
        "categories": [VehicleCategory.SCOOTER, VehicleCategory.DUAL_CONTROL_CAR],
        "shift_type": ShiftType.EVENING,
        "shift_start": time(13, 0),
        "shift_end": time(20, 0),
    },
    {
        "email": "suresh.patil@firstgear.com",
        "employee_code": "FG-INS-004",
        "full_name": "Suresh Patil",
        "phone": "9822001004",
        "gender": InstructorGender.MALE,
        "licence_number": "MH12-2013-0004411",
        "licence_expiry": date(2031, 11, 20),
        "experience_years": 12,
        "joining_date": date(2019, 3, 5),
        "compensation_model": CompensationModel.HOURLY,
        "compensation_rate": Decimal("390.00"),
        "categories": [VehicleCategory.DUAL_CONTROL_CAR, VehicleCategory.OTHER],
        "shift_type": ShiftType.MORNING,
        "shift_start": time(6, 0),
        "shift_end": time(13, 0),
    },
    {
        "email": "kavita.joshi@firstgear.com",
        "employee_code": "FG-INS-005",
        "full_name": "Kavita Joshi",
        "phone": "9822001005",
        "gender": InstructorGender.FEMALE,
        "licence_number": "MH12-2017-0006677",
        "licence_expiry": date(2033, 2, 12),
        "experience_years": 7,
        "joining_date": date(2022, 8, 1),
        "compensation_model": CompensationModel.HOURLY,
        "compensation_rate": Decimal("360.00"),
        "categories": [VehicleCategory.DUAL_CONTROL_CAR, VehicleCategory.SCOOTER, VehicleCategory.SIMULATOR],
        "shift_type": ShiftType.EVENING,
        "shift_start": time(13, 0),
        "shift_end": time(20, 0),
    },
    {
        "email": "vikas.sawant@firstgear.com",
        "employee_code": "FG-INS-006",
        "full_name": "Vikas Sawant",
        "phone": "9822001006",
        "gender": InstructorGender.MALE,
        "licence_number": "MH12-2015-0007788",
        "licence_expiry": date(2032, 9, 18),
        "experience_years": 9,
        "joining_date": date(2021, 5, 11),
        "compensation_model": CompensationModel.HOURLY,
        "compensation_rate": Decimal("355.00"),
        "categories": [VehicleCategory.DUAL_CONTROL_CAR],
        "shift_type": ShiftType.MORNING,
        "shift_start": time(6, 0),
        "shift_end": time(13, 0),
    },
    {
        "email": "manisha.kale@firstgear.com",
        "employee_code": "FG-INS-007",
        "full_name": "Manisha Kale",
        "phone": "9822001007",
        "gender": InstructorGender.FEMALE,
        "licence_number": "MH12-2016-0008899",
        "licence_expiry": date(2033, 7, 1),
        "experience_years": 8,
        "joining_date": date(2022, 2, 18),
        "compensation_model": CompensationModel.HOURLY,
        "compensation_rate": Decimal("350.00"),
        "categories": [VehicleCategory.DUAL_CONTROL_CAR, VehicleCategory.OTHER, VehicleCategory.SCOOTER],
        "shift_type": ShiftType.EVENING,
        "shift_start": time(13, 0),
        "shift_end": time(20, 0),
    },
    {
        "email": "mahesh.shinde@firstgear.com",
        "employee_code": "FG-INS-008",
        "full_name": "Mahesh Shinde",
        "phone": "9822001008",
        "gender": InstructorGender.MALE,
        "licence_number": "MH12-2018-0009911",
        "licence_expiry": date(2034, 6, 30),
        "experience_years": 6,
        "joining_date": date(2023, 1, 9),
        "compensation_model": CompensationModel.PER_LESSON,
        "compensation_rate": Decimal("240.00"),
        "categories": [VehicleCategory.SCOOTER, VehicleCategory.DUAL_CONTROL_CAR],
        "shift_type": ShiftType.MORNING,
        "shift_start": time(6, 0),
        "shift_end": time(13, 0),
    },
    {
        "email": "nikhil.more@firstgear.com",
        "employee_code": "FG-INS-009",
        "full_name": "Nikhil More",
        "phone": "9822001009",
        "gender": InstructorGender.MALE,
        "licence_number": "MH12-2019-0010022",
        "licence_expiry": date(2034, 12, 15),
        "experience_years": 5,
        "joining_date": date(2024, 2, 1),
        "compensation_model": CompensationModel.HOURLY,
        "compensation_rate": Decimal("330.00"),
        "categories": [VehicleCategory.DUAL_CONTROL_CAR, VehicleCategory.SIMULATOR],
        "shift_type": ShiftType.EVENING,
        "shift_start": time(13, 0),
        "shift_end": time(20, 0),
    },
    {
        "email": "deepa.chavan@firstgear.com",
        "employee_code": "FG-INS-010",
        "full_name": "Deepa Chavan",
        "phone": "9822001010",
        "gender": InstructorGender.FEMALE,
        "licence_number": "MH12-2019-0011133",
        "licence_expiry": date(2034, 10, 10),
        "experience_years": 5,
        "joining_date": date(2024, 5, 14),
        "compensation_model": CompensationModel.PER_LESSON,
        "compensation_rate": Decimal("245.00"),
        "categories": [VehicleCategory.SCOOTER, VehicleCategory.DUAL_CONTROL_CAR],
        "shift_type": ShiftType.EVENING,
        "shift_start": time(13, 0),
        "shift_end": time(20, 0),
    },
]

DEMO_VEHICLES = [
    {"registration_number": "MH12FG1001", "vehicle_type": VehicleCategory.DUAL_CONTROL_CAR, "brand": "Maruti Suzuki", "model": "Swift Dual-Control", "transmission_type": TransmissionType.MANUAL, "fuel_type": FuelType.PETROL, "is_dual_control": True, "odometer_km": 24500},
    {"registration_number": "MH12FG1002", "vehicle_type": VehicleCategory.DUAL_CONTROL_CAR, "brand": "Hyundai", "model": "Grand i10 Dual-Control", "transmission_type": TransmissionType.MANUAL, "fuel_type": FuelType.CNG, "is_dual_control": True, "odometer_km": 31200},
    {"registration_number": "MH12FG1003", "vehicle_type": VehicleCategory.DUAL_CONTROL_CAR, "brand": "Maruti Suzuki", "model": "WagonR Dual-Control", "transmission_type": TransmissionType.MANUAL, "fuel_type": FuelType.CNG, "is_dual_control": True, "odometer_km": 28400},
    {"registration_number": "MH12FG1004", "vehicle_type": VehicleCategory.DUAL_CONTROL_CAR, "brand": "Tata", "model": "Tiago Dual-Control", "transmission_type": TransmissionType.MANUAL, "fuel_type": FuelType.PETROL, "is_dual_control": True, "odometer_km": 19300},
    {"registration_number": "MH12FG1005", "vehicle_type": VehicleCategory.DUAL_CONTROL_CAR, "brand": "Maruti Suzuki", "model": "Swift AMT Dual-Control", "transmission_type": TransmissionType.AUTOMATIC, "fuel_type": FuelType.PETROL, "is_dual_control": True, "odometer_km": 16200},
    {"registration_number": "MH12FG1006", "vehicle_type": VehicleCategory.DUAL_CONTROL_CAR, "brand": "Hyundai", "model": "i20 Dual-Control", "transmission_type": TransmissionType.MANUAL, "fuel_type": FuelType.PETROL, "is_dual_control": True, "odometer_km": 22100},
    {"registration_number": "MH12FG1007", "vehicle_type": VehicleCategory.DUAL_CONTROL_CAR, "brand": "Maruti Suzuki", "model": "Baleno Dual-Control", "transmission_type": TransmissionType.MANUAL, "fuel_type": FuelType.PETROL, "is_dual_control": True, "odometer_km": 20800},
    {"registration_number": "MH12FG1008", "vehicle_type": VehicleCategory.DUAL_CONTROL_CAR, "brand": "Tata", "model": "Altroz Dual-Control", "transmission_type": TransmissionType.MANUAL, "fuel_type": FuelType.DIESEL, "is_dual_control": True, "odometer_km": 26700},
    {"registration_number": "MH12FG1009", "vehicle_type": VehicleCategory.DUAL_CONTROL_CAR, "brand": "Maruti Suzuki", "model": "Celerio AMT Dual-Control", "transmission_type": TransmissionType.AUTOMATIC, "fuel_type": FuelType.PETROL, "is_dual_control": True, "odometer_km": 14100},
    {"registration_number": "MH12FG1010", "vehicle_type": VehicleCategory.DUAL_CONTROL_CAR, "brand": "Honda", "model": "Amaze Dual-Control", "transmission_type": TransmissionType.MANUAL, "fuel_type": FuelType.PETROL, "is_dual_control": True, "odometer_km": 18500},
    {"registration_number": "MH12FG1011", "vehicle_type": VehicleCategory.DUAL_CONTROL_CAR, "brand": "Hyundai", "model": "Aura Dual-Control", "transmission_type": TransmissionType.MANUAL, "fuel_type": FuelType.CNG, "is_dual_control": True, "odometer_km": 29900},
    {"registration_number": "MH12FG1012", "vehicle_type": VehicleCategory.DUAL_CONTROL_CAR, "brand": "Maruti Suzuki", "model": "Dzire Dual-Control", "transmission_type": TransmissionType.MANUAL, "fuel_type": FuelType.CNG, "is_dual_control": True, "odometer_km": 33400},
    {"registration_number": "MH12FG2001", "vehicle_type": VehicleCategory.SCOOTER, "brand": "Honda", "model": "Activa 6G", "transmission_type": TransmissionType.CVT, "fuel_type": FuelType.PETROL, "is_dual_control": False, "odometer_km": 11400},
    {"registration_number": "MH12FG2002", "vehicle_type": VehicleCategory.SCOOTER, "brand": "TVS", "model": "Jupiter 125", "transmission_type": TransmissionType.CVT, "fuel_type": FuelType.PETROL, "is_dual_control": False, "odometer_km": 9800},
    {"registration_number": "MH12FG2003", "vehicle_type": VehicleCategory.SCOOTER, "brand": "Suzuki", "model": "Access 125", "transmission_type": TransmissionType.CVT, "fuel_type": FuelType.PETROL, "is_dual_control": False, "odometer_km": 12200},
    {"registration_number": "MH12FG2004", "vehicle_type": VehicleCategory.SCOOTER, "brand": "Honda", "model": "Activa 6G", "transmission_type": TransmissionType.CVT, "fuel_type": FuelType.PETROL, "is_dual_control": False, "odometer_km": 8600},
    {"registration_number": "MH12FG2005", "vehicle_type": VehicleCategory.SCOOTER, "brand": "TVS", "model": "iQube EV", "transmission_type": TransmissionType.CVT, "fuel_type": FuelType.ELECTRIC, "is_dual_control": False, "odometer_km": 4200},
    {"registration_number": "MH12FG2006", "vehicle_type": VehicleCategory.SCOOTER, "brand": "Ather", "model": "450S EV", "transmission_type": TransmissionType.CVT, "fuel_type": FuelType.ELECTRIC, "is_dual_control": False, "odometer_km": 3700},
    {"registration_number": "MH12SIM001", "vehicle_type": VehicleCategory.SIMULATOR, "brand": "FirstGear", "model": "SimDrive Pro", "transmission_type": TransmissionType.MANUAL, "fuel_type": FuelType.ELECTRIC, "is_dual_control": False, "odometer_km": 0},
    {"registration_number": "MH12SIM002", "vehicle_type": VehicleCategory.SIMULATOR, "brand": "FirstGear", "model": "SimDrive Pro", "transmission_type": TransmissionType.MANUAL, "fuel_type": FuelType.ELECTRIC, "is_dual_control": False, "odometer_km": 0},
]


def seed_reference_and_demo_data(*, include_demo_fleet_and_staff: bool = True) -> None:
    seed_courses()
    db = SessionLocal()
    try:
        # 1. Driving Skills
        for code, name, cat in DRIVING_SKILLS:
            if not db.scalar(select(DrivingSkill).where(DrivingSkill.code == code)):
                db.add(DrivingSkill(code=code, name=name, category=cat, is_active=True))
        db.flush()

        # 2. Question Categories & Questions
        cat_map: dict[str, QuestionCategory] = {}
        for code, name, desc in QUESTION_CATEGORIES:
            cat = db.scalar(
                select(QuestionCategory).where(QuestionCategory.code == code)
            )
            if not cat:
                cat = QuestionCategory(
                    code=code, name=name, description=desc, is_active=True
                )
                db.add(cat)
                db.flush()
            cat_map[code] = cat

        for qdata in SAMPLE_QUESTIONS:
            cat = cat_map[qdata["category_code"]]
            existing_q = db.scalar(
                select(Question).where(
                    Question.category_id == cat.id,
                    Question.prompt == qdata["prompt"],
                )
            )
            if not existing_q:
                db.add(
                    Question(
                        category_id=cat.id,
                        prompt=qdata["prompt"],
                        options=qdata["options"],
                        correct_option=qdata["correct_option"],
                        explanation=qdata["explanation"],
                        difficulty=qdata["difficulty"],
                        is_active=True,
                    )
                )

        # 2b. Reference Classrooms for Road Signs & Theory classes
        for cdata in DEMO_CLASSROOMS:
            if not db.scalar(
                select(Classroom).where(Classroom.code == cdata["code"])
            ):
                db.add(Classroom(**cdata, is_active=True))

        if include_demo_fleet_and_staff:
            # 3. Demo Receptionist (only if email doesn't exist)
            rec_email = "reception@firstgear.com"
            if not db.scalar(
                select(User).where(func.lower(User.email) == rec_email)
            ):
                db.add(
                    User(
                        email=rec_email,
                        password_hash=hash_password("Reception@12345"),
                        full_name="Meera Joshi",
                        phone="9822000100",
                        role=UserRole.RECEPTIONIST,
                        is_active=True,
                    )
                )
                db.flush()

            # 4. Demo Instructors & Weekly Shifts
            for item in DEMO_INSTRUCTORS:
                user = db.scalar(
                    select(User).where(func.lower(User.email) == item["email"])
                )
                if not user:
                    user = User(
                        email=item["email"],
                        password_hash=hash_password("Instructor@12345"),
                        full_name=item["full_name"],
                        phone=item["phone"],
                        role=UserRole.INSTRUCTOR,
                        is_active=True,
                    )
                    db.add(user)
                    db.flush()

                inst = db.scalar(
                    select(Instructor).where(
                        Instructor.employee_code == item["employee_code"]
                    )
                )
                if not inst:
                    inst = Instructor(
                        user_id=user.id,
                        employee_code=item["employee_code"],
                        full_name=item["full_name"],
                        phone=item["phone"],
                        email=item["email"],
                        gender=item["gender"],
                        employment_status=EmploymentStatus.ACTIVE,
                        licence_number=item["licence_number"],
                        licence_expiry=item["licence_expiry"],
                        experience_years=item["experience_years"],
                        joining_date=item["joining_date"],
                        compensation_model=item["compensation_model"],
                        compensation_rate=item["compensation_rate"],
                        is_active=True,
                    )
                    db.add(inst)
                    db.flush()

                    for cat in item["categories"]:
                        db.add(
                            InstructorVehicleCategory(
                                instructor_id=inst.id, vehicle_category=cat
                            )
                        )
                    for dow in range(7):
                        db.add(
                            InstructorShift(
                                instructor_id=inst.id,
                                shift_type=item["shift_type"],
                                day_of_week=dow,
                                start_time=item["shift_start"],
                                end_time=item["shift_end"],
                                is_active=True,
                            )
                        )

                else:
                    for cat in item["categories"]:
                        has_cat = db.scalar(
                            select(InstructorVehicleCategory.id).where(
                                InstructorVehicleCategory.instructor_id == inst.id,
                                InstructorVehicleCategory.vehicle_category == cat,
                            )
                        )
                        if not has_cat:
                            db.add(
                                InstructorVehicleCategory(
                                    instructor_id=inst.id, vehicle_category=cat
                                )
                            )

            # 5. Demo Vehicles
            for vdata in DEMO_VEHICLES:
                if not db.scalar(
                    select(Vehicle).where(
                        Vehicle.registration_number == vdata["registration_number"]
                    )
                ):
                    db.add(
                        Vehicle(
                            **vdata,
                            is_active=True,
                            availability_status=VehicleAvailabilityStatus.AVAILABLE,
                            insurance_expiry=date(2027, 6, 30),
                            registration_expiry=date(2035, 1, 1),
                            puc_expiry=date(2027, 3, 31),
                            service_due_date=date(2027, 2, 28),
                        )
                    )

        db.commit()
        print("Reference and demo data seeded successfully.")
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    seed_reference_and_demo_data()
