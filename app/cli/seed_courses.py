from decimal import Decimal

from sqlalchemy import select, func

from app.core.config import settings
from app.db.session import SessionLocal

from app.modules.courses.models import (
    Course,
    CourseComponent,
    CoursePricingModel,
    CourseComponentType,
)


COURSES = [
    {
        "code": "TWO_WHEELER",
        "name": "Two-Wheeler",
        "description": "Scooter riding lessons and road signs class.",
        "price": Decimal("3500.00"),
        "included_govt_fee_amount": Decimal("0.00"),
        "pricing_model": CoursePricingModel.FIXED_PACKAGE,
        "components": [
            {
                "component_type": CourseComponentType.DRIVING_LESSON,
                "label": "Scooter riding lesson",
                "quantity": 10,
                "duration_minutes": 30,
                "vehicle_type": "scooter",
            },
            {
                "component_type": CourseComponentType.ROAD_SIGNS_CLASS,
                "label": "Road signs class",
                "quantity": 1,
            },
        ],
    },
    {
        "code": "CAR_LEARNER",
        "name": "Car Learner",
        "description": "Complete beginner car learning package.",
        "price": Decimal("7500.00"),
        "included_govt_fee_amount": Decimal("0.00"),
        "pricing_model": CoursePricingModel.FIXED_PACKAGE,
        "components": [
            {
                "component_type": CourseComponentType.DRIVING_LESSON,
                "label": "Dual-control car driving lesson",
                "quantity": 20,
                "duration_minutes": 45,
                "vehicle_type": "dual_control_car",
            },
            {
                "component_type": CourseComponentType.PICKUP_SERVICE,
                "label": "Home pickup service",
                "quantity": 1,
            },
            {
                "component_type": CourseComponentType.THEORY_ACCESS,
                "label": "Theory classes access",
                "quantity": 1,
            },
            {
                "component_type": CourseComponentType.SIMULATOR_SESSION,
                "label": "Simulator session",
                "quantity": 4,
            },
        ],
    },
    {
        "code": "CAR_LICENCE",
        "name": "Car + Licence",
        "description": "Car learner package with licence and RTO assistance.",
        "price": Decimal("10500.00"),
        "included_govt_fee_amount": settings.CAR_LICENCE_INCLUDED_GOVT_FEE,
        "pricing_model": CoursePricingModel.FIXED_PACKAGE,
        "components": [
            {
                "component_type": CourseComponentType.DRIVING_LESSON,
                "label": "Dual-control car driving lesson",
                "quantity": 20,
                "duration_minutes": 45,
                "vehicle_type": "dual_control_car",
            },
            {
                "component_type": CourseComponentType.PICKUP_SERVICE,
                "label": "Home pickup service",
                "quantity": 1,
            },
            {
                "component_type": CourseComponentType.THEORY_ACCESS,
                "label": "Theory classes access",
                "quantity": 1,
            },
            {
                "component_type": CourseComponentType.SIMULATOR_SESSION,
                "label": "Simulator session",
                "quantity": 4,
            },
            {
                "component_type": CourseComponentType.LICENCE_ASSISTANCE,
                "label": "Licence form assistance",
                "quantity": 1,
            },
            {
                "component_type": CourseComponentType.RTO_TEST_BOOKING,
                "label": "RTO driving test booking",
                "quantity": 1,
            },
            {
                "component_type": CourseComponentType.TEST_DAY_VEHICLE,
                "label": "School vehicle on test day",
                "quantity": 1,
            },
        ],
    },
    {
        "code": "REFRESHER",
        "name": "Refresher",
        "description": "One-hour lesson for existing licence holders.",
        "price": Decimal("700.00"),
        "pricing_model": CoursePricingModel.PER_LESSON,
        "components": [
            {
                "component_type": CourseComponentType.DRIVING_LESSON,
                "label": "Refresher driving lesson",
                "quantity": 1,
                "duration_minutes": 60,
            },
        ],
    },
]


def seed_courses():
    db = SessionLocal()

    try:
        for item in COURSES:

            course = db.scalar(
                select(Course).where(
                    Course.code == item["code"]
                )
            )

            if not course:
                course = Course(
                    code=item["code"],
                    name=item["name"],
                    description=item["description"],
                    price=item["price"],
                    included_govt_fee_amount=item.get(
                        "included_govt_fee_amount", Decimal("0.00")
                    ),
                    currency="INR",
                    pricing_model=item["pricing_model"],
                    is_active=True,
                )

                db.add(course)
                db.flush()
            elif (
                item.get("included_govt_fee_amount", Decimal("0.00")) > Decimal("0.00")
                and course.included_govt_fee_amount == Decimal("0.00")
                and course.price == item["price"]
            ):
                course.included_govt_fee_amount = item["included_govt_fee_amount"]

            component_count = db.scalar(
                select(func.count(CourseComponent.id))
                .where(CourseComponent.course_id == course.id)
            )

            if component_count == 0:
                for component in item["components"]:
                    db.add(
                        CourseComponent(
                            course_id=course.id,
                            **component,
                        )
                    )

            print(f"Processed: {item['name']}")

        db.commit()
        print("Course catalogue seeded successfully.")

    except Exception:
        db.rollback()
        raise

    finally:
        db.close()


if __name__ == "__main__":
    seed_courses()