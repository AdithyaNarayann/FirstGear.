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
from app.modules.scheduling.models import InstructorShift, ShiftType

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
        "categories": [VehicleCategory.DUAL_CONTROL_CAR, VehicleCategory.SIMULATOR],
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
]

DEMO_VEHICLES = [
    {
        "registration_number": "MH12FG1001",
        "vehicle_type": VehicleCategory.DUAL_CONTROL_CAR,
        "brand": "Maruti Suzuki",
        "model": "Swift Dual-Control",
        "transmission_type": TransmissionType.MANUAL,
        "fuel_type": FuelType.PETROL,
        "is_dual_control": True,
        "odometer_km": 24500,
    },
    {
        "registration_number": "MH12FG1002",
        "vehicle_type": VehicleCategory.DUAL_CONTROL_CAR,
        "brand": "Hyundai",
        "model": "Grand i10 Dual-Control",
        "transmission_type": TransmissionType.MANUAL,
        "fuel_type": FuelType.CNG,
        "is_dual_control": True,
        "odometer_km": 31200,
    },
    {
        "registration_number": "MH12FG2001",
        "vehicle_type": VehicleCategory.SCOOTER,
        "brand": "Honda",
        "model": "Activa 6G",
        "transmission_type": TransmissionType.CVT,
        "fuel_type": FuelType.PETROL,
        "is_dual_control": False,
        "odometer_km": 11400,
    },
    {
        "registration_number": "MH12SIM001",
        "vehicle_type": VehicleCategory.SIMULATOR,
        "brand": "FirstGear",
        "model": "SimDrive Pro",
        "transmission_type": TransmissionType.MANUAL,
        "fuel_type": FuelType.ELECTRIC,
        "is_dual_control": False,
        "odometer_km": 0,
    },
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
