"""Deterministic Mock Provider for unit testing and CI."""

import hashlib
from typing import Any

from backend.diagnostics.providers.base import LLMProvider


class MockProvider(LLMProvider):
    """Predictable mock implementation of LLMProvider."""

    def __init__(
        self,
        mode: str = "valid",
        vision_available: bool = True,
        canned_response: dict[str, Any] | None = None
    ):
        self.mode = mode
        self.vision_available = vision_available
        self.canned_response = canned_response
        self.call_count = 0
        self.last_system_prompt: str | None = None
        self.last_user_prompt: str | None = None
        self.last_images: list[bytes] | None = None

    def generate_json(
        self,
        system: str,
        user: str,
        images: list[bytes] | None = None,
        schema: dict[str, Any] | None = None,
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        self.call_count += 1
        self.last_system_prompt = system
        self.last_user_prompt = user
        self.last_images = images

        if images and not self.vision_available:
            raise RuntimeError("Vision model currently unavailable")

        usage = {
            "model": "mock-qwen-2.5",
            "input_tokens": 520,
            "output_tokens": 180,
            "latency_ms": 42
        }

        if self.canned_response:
            return self.canned_response, usage

        if self.mode == "invalid_json":
            # Returns a malformed dict or non-conforming schema
            return {"bad_field": "corrupted"}, usage

        if self.mode == "repairable":
            if self.call_count == 1:
                # First call invalid (missing summary and probable_causes)
                return {"summary": "", "invalid": True}, usage
            # Second call valid
            return self._default_valid_response(), usage

        if self.mode == "always_invalid":
            return {"summary": "", "invalid": True}, usage

        if self.mode == "prompt_injection":
            resp = self._default_valid_response(user)
            resp["safety_flags"].append({
                "type": "prompt_injection_suspected",
                "severity": "warning",
                "message": "User text attempted to alter diagnostic instructions."
            })
            return resp, usage

        return self._default_valid_response(user), usage

    def embed(self, texts: list[str]) -> list[list[float]]:
        embeddings: list[list[float]] = []
        for text in texts:
            # Deterministic pseudo-embedding of dimension 1024 derived from text hash
            h = hashlib.sha256(text.encode("utf-8")).digest()
            vec = [(b / 255.0) - 0.5 for b in h]
            # Tile up to 1024 dims
            expanded = (vec * (1024 // len(vec) + 1))[:1024]
            # Normalise
            norm = (sum(x * x for x in expanded) ** 0.5) or 1.0
            embeddings.append([round(x / norm, 6) for x in expanded])
        return embeddings

    def transcribe(
        self,
        audio_bytes: bytes,
        language_hint: str | None = None
    ) -> dict[str, Any]:
        return {
            "text": "Washing machine making loud grinding noise during drain cycle.",
            "language": language_hint or "en"
        }

    def _default_valid_response(self, user_prompt: str = "") -> dict[str, Any]:
        lowered = user_prompt.lower()

        # 1. Refrigeration & Freezing
        if "refrigerat" in lowered or "freezer" in lowered or "fridge" in lowered or "frost" in lowered:
            return {
                "summary": "Refrigerator defrost system malfunction or compressor start relay issue.",
                "probable_causes": [
                    {
                        "cause": "Defrost heater and bimetal relay failure",
                        "likelihood": 0.70,
                        "evidence": ["Excess frost on evaporator cover", "Warm fresh food compartment"],
                        "diagnostic_steps": ["Check defrost heater continuity", "Inspect bimetal thermostat"],
                        "part_skus": ["PRT-108"]
                    },
                    {
                        "cause": "Evaporator fan motor bearing failure",
                        "likelihood": 0.20,
                        "evidence": ["Loud buzzing noise from fan housing"],
                        "diagnostic_steps": ["Spin fan blade manually", "Measure fan motor voltage"],
                        "part_skus": []
                    }
                ],
                "required_skill_category": "Refrigeration & Freezing",
                "suggested_urgency": "urgent" if "beeping" in lowered or "alarm" in lowered else "normal",
                "estimated_hours_min": 1.0,
                "estimated_hours_max": 2.0,
                "needs_onsite_inspection": True,
                "safety_flags": [],
                "customer_safety_advice": None,
                "customer_questions": ["Is the back panel of the freezer covered in frost?"],
                "confidence": 0.85,
                "reasoning_brief": "Defrost cycle failure leads to evaporator ice accumulation and airflow restriction."
            }

        # 2. Heating and Cooling (Air Conditioners)
        if "ac" in lowered or "cooling" in lowered or "louver" in lowered or "air conditioner" in lowered:
            if "louver" in lowered:
                return {
                    "summary": "Air conditioner airflow swing louver stepper motor jam.",
                    "probable_causes": [
                        {
                            "cause": "Defective stepper louver motor mechanism",
                            "likelihood": 0.85,
                            "evidence": ["Horizontal flap stuck halfway", "Clicking gear sound"],
                            "diagnostic_steps": ["Inspect louver drive gear teeth", "Test motor coil resistance"],
                            "part_skus": ["PRT-115"]
                        }
                    ],
                    "required_skill_category": "Heating and Cooling",
                    "suggested_urgency": "normal",
                    "estimated_hours_min": 0.5,
                    "estimated_hours_max": 1.0,
                    "needs_onsite_inspection": True,
                    "safety_flags": [],
                    "customer_safety_advice": None,
                    "customer_questions": ["Did the flap click repeatedly when turned on?"],
                    "confidence": 0.92,
                    "reasoning_brief": "Direct correlation between jammed flap and stepper motor gear failure."
                }
            if "refrigerant" in lowered or "gas" in lowered or "hiss" in lowered:
                return {
                    "summary": "Air conditioner refrigerant micro-leak at flare joint connection.",
                    "probable_causes": [
                        {
                            "cause": "Refrigerant leak at outdoor service valve flare nut",
                            "likelihood": 0.80,
                            "evidence": ["Warm air discharged from indoor fan", "Hissing audible near valve"],
                            "diagnostic_steps": ["Electronic halogen leak detector scan", "Pressure gauge reading"],
                            "part_skus": ["PRT-001"]
                        }
                    ],
                    "required_skill_category": "Heating and Cooling",
                    "suggested_urgency": "normal",
                    "estimated_hours_min": 1.5,
                    "estimated_hours_max": 2.5,
                    "needs_onsite_inspection": True,
                    "safety_flags": [],
                    "customer_safety_advice": None,
                    "customer_questions": ["Is there any ice on the outdoor copper pipes?"],
                    "confidence": 0.89,
                    "reasoning_brief": "Loss of cooling with hissing confirms refrigerant charge depletion."
                }
            return {
                "summary": "Air conditioner indoor thermistor sensor failure and inverter trip.",
                "probable_causes": [
                    {
                        "cause": "Defective indoor thermistor temperature sensor",
                        "likelihood": 0.75,
                        "evidence": ["Blinking timer indicator light", "Compressor cuts off after 3 minutes"],
                        "diagnostic_steps": ["Measure thermistor resistance at 25C", "Check indoor PCB connection"],
                        "part_skus": ["PRT-092"]
                    }
                ],
                "required_skill_category": "Heating and Cooling",
                "suggested_urgency": "urgent" if "overflow" in lowered else "normal",
                "estimated_hours_min": 1.0,
                "estimated_hours_max": 1.5,
                "needs_onsite_inspection": True,
                "safety_flags": [],
                "customer_safety_advice": None,
                "customer_questions": ["What color is the blinking LED indicator?"],
                "confidence": 0.90,
                "reasoning_brief": "Blinking timer LED and compressor cutoff indicate sensor out-of-range protection."
            }

        # 3. Dishwashers & Ventilation
        if "dishwasher" in lowered or "e24" in lowered or "hood" in lowered:
            return {
                "summary": "Dishwasher drainage system blockage or drain pump impeller obstruction.",
                "probable_causes": [
                    {
                        "cause": "Siphon filter blockage and drain pump restriction",
                        "likelihood": 0.80,
                        "evidence": ["Error E24 displayed", "Water retained in bottom sump"],
                        "diagnostic_steps": ["Remove filter mesh and check pump chamber", "Test drain pump spin"],
                        "part_skus": ["PRT-045"]
                    }
                ],
                "required_skill_category": "Dishwashers & Ventilation",
                "suggested_urgency": "urgent" if ("i30" in lowered or "e15" in lowered or "flood" in lowered) else "normal",
                "estimated_hours_min": 1.0,
                "estimated_hours_max": 1.5,
                "needs_onsite_inspection": True,
                "safety_flags": [],
                "customer_safety_advice": None,
                "customer_questions": ["Is there water pooling at the bottom of the tub?"],
                "confidence": 0.91,
                "reasoning_brief": "Error code E24 specifically denotes water discharge timeout."
            }

        # 4. Cooking Equipment
        if "oven" in lowered or "induction" in lowered or "hob" in lowered or "burner" in lowered or "cook" in lowered:
            return {
                "summary": "Cooking appliance heating module or safety thermocouple failure.",
                "probable_causes": [
                    {
                        "cause": "Defective thermocouple safety valve sensor or heating element",
                        "likelihood": 0.75,
                        "evidence": ["Flame extinguishes when knob released", "Zone displays error"],
                        "diagnostic_steps": ["Measure thermocouple millivolt output", "Inspect burner flame path"],
                        "part_skus": []
                    }
                ],
                "required_skill_category": "Cooking Equipment",
                "suggested_urgency": "normal",
                "estimated_hours_min": 1.0,
                "estimated_hours_max": 2.0,
                "needs_onsite_inspection": True,
                "safety_flags": [],
                "customer_safety_advice": None,
                "customer_questions": ["Does the burner stay lit while holding the knob down?"],
                "confidence": 0.86,
                "reasoning_brief": "Flame cutoff upon knob release points directly to thermocouple or solenoid."
            }

        # 5. Fans & Climate Aids
        if "fan" in lowered or "purifier" in lowered:
            return {
                "summary": "Ceiling fan mechanical imbalance or air purifier sensor saturation.",
                "probable_causes": [
                    {
                        "cause": "Ceiling fan downrod ball joint wear or blade balance offset",
                        "likelihood": 0.75,
                        "evidence": ["Excessive wobbling at high speed", "Knocking sound at canopy"],
                        "diagnostic_steps": ["Verify blade pitch alignment", "Inspect downrod ceiling bracket"],
                        "part_skus": []
                    }
                ],
                "required_skill_category": "Fans & Climate Aids",
                "suggested_urgency": "urgent" if "wobbl" in lowered else "normal",
                "estimated_hours_min": 0.5,
                "estimated_hours_max": 1.0,
                "needs_onsite_inspection": True,
                "safety_flags": [],
                "customer_safety_advice": None,
                "customer_questions": ["Does the wobble happen on low speed or only high speed?"],
                "confidence": 0.87,
                "reasoning_brief": "Ceiling fan oscillation and knocking are characteristic of downrod ball or blade pitch variance."
            }

        # 6. Televisions & Home Entertainment
        if "tv" in lowered or "screen" in lowered or "television" in lowered or "display" in lowered or "oled" in lowered:
            return {
                "summary": "Television display backlight or power supply board failure.",
                "probable_causes": [
                    {
                        "cause": "Defective LED backlight strips or driver circuit",
                        "likelihood": 0.80,
                        "evidence": ["Sound works but display is dark", "Flashlight reveals faint image"],
                        "diagnostic_steps": ["Flashlight test on LCD panel", "Measure LED driver DC output"],
                        "part_skus": []
                    },
                    {
                        "cause": "T-con board and COF ribbon cable contact fault",
                        "likelihood": 0.15,
                        "evidence": ["Horizontal colored lines across display"],
                        "diagnostic_steps": ["Inspect ribbon cable connections", "Check LVDS voltage"],
                        "part_skus": []
                    }
                ],
                "required_skill_category": "Televisions & Home Entertainment",
                "suggested_urgency": "normal",
                "estimated_hours_min": 1.5,
                "estimated_hours_max": 2.5,
                "needs_onsite_inspection": True,
                "safety_flags": [],
                "customer_safety_advice": None,
                "customer_questions": ["Can you see faint outlines when shining a torch onto the screen?"],
                "confidence": 0.90,
                "reasoning_brief": "Audio presence with total dark screen is classic LED backlight string failure."
            }

        # 7. Kitchen & Food Prep
        if "processor" in lowered or "mixer" in lowered or "juicer" in lowered or "blender" in lowered or "espresso" in lowered:
            return {
                "summary": "Food prep appliance safety interlock switch, vibration pump, or planetary gear wear.",
                "probable_causes": [
                    {
                        "cause": "Safety interlock lid switch or microswitch failure",
                        "likelihood": 0.50,
                        "evidence": ["Motor will not engage with bowl locked", "Interlock lever worn"],
                        "diagnostic_steps": ["Test microswitch continuity with multimeter", "Check bowl alignment tab"],
                        "part_skus": []
                    },
                    {
                        "cause": "Ulka vibration pump or solenoid scale blockage",
                        "likelihood": 0.30,
                        "evidence": ["Low pressure extraction", "Pump vibrates without water flow"],
                        "diagnostic_steps": ["Inspect OPV valve", "Descale flow path"],
                        "part_skus": []
                    },
                    {
                        "cause": "Planetary gearbox food grade grease breakdown",
                        "likelihood": 0.20,
                        "evidence": ["Oil weeping from planetary beater hub"],
                        "diagnostic_steps": ["Repack food grade grease", "Replace lower seal gasket"],
                        "part_skus": []
                    }
                ],
                "required_skill_category": "Kitchen & Food Prep",
                "suggested_urgency": "normal",
                "estimated_hours_min": 1.0,
                "estimated_hours_max": 2.0,
                "needs_onsite_inspection": True,
                "safety_flags": [],
                "customer_safety_advice": None,
                "customer_questions": ["Is the bowl or container clicked securely into place?"],
                "confidence": 0.88,
                "reasoning_brief": "Safety interlock and scale restriction are top causes in countertop food prep appliances."
            }

        # 8. Garment Care & Cleaning
        if "steam" in lowered or "iron" in lowered or "vacuum" in lowered or "roborock" in lowered or "suction" in lowered:
            return {
                "summary": "Garment care or vacuum appliance airway blockage, boiler limescale, or lidar obstruction.",
                "probable_causes": [
                    {
                        "cause": "Boiler tank calc buildup or limescale deposit",
                        "likelihood": 0.45,
                        "evidence": ["Spitting brown mineral water", "No steam emission"],
                        "diagnostic_steps": ["Flush boiler chamber with de-calc solution", "Inspect steam solenoid"],
                        "part_skus": []
                    },
                    {
                        "cause": "Vacuum airway blockage or clogged HEPA filter",
                        "likelihood": 0.35,
                        "evidence": ["Motor pulsing intermittently", "Suction pressure loss"],
                        "diagnostic_steps": ["Inspect cyclone mesh duct", "Wash or replace HEPA filter"],
                        "part_skus": []
                    },
                    {
                        "cause": "Robot vacuum LiDAR turret motor jam",
                        "likelihood": 0.20,
                        "evidence": ["Error 1 LDS sensor stuck", "Rotates in place"],
                        "diagnostic_steps": ["Clear entangled hair from turret belt", "Test LDS motor spin"],
                        "part_skus": []
                    }
                ],
                "required_skill_category": "Garment Care & Cleaning",
                "suggested_urgency": "normal",
                "estimated_hours_min": 0.5,
                "estimated_hours_max": 1.5,
                "needs_onsite_inspection": True,
                "safety_flags": [],
                "customer_safety_advice": None,
                "customer_questions": ["Have you cleaned or rinsed the filter recently?"],
                "confidence": 0.89,
                "reasoning_brief": "Limescale in steamers and filter restriction in vacuums account for the vast majority of faults."
            }

        # 9. Laundry Equipment (Default fallback)
        return {
            "summary": "Front-load washing machine drain pump failure resulting in Error OE and water stagnation.",
            "probable_causes": [
                {
                    "cause": "Defective drain pump impeller motor",
                    "likelihood": 0.75,
                    "evidence": ["Error OE displayed on LED panel", "Standing water in drum"],
                    "diagnostic_steps": ["Inspect drain filter", "Measure pump motor winding resistance"],
                    "part_skus": ["PRT-045"]
                },
                {
                    "cause": "Drain hose blockage or siphon restriction",
                    "likelihood": 0.20,
                    "evidence": ["Pump hums but cannot evacuate water"],
                    "diagnostic_steps": ["Check drain hose for kinks or lint"],
                    "part_skus": []
                }
            ],
            "required_skill_category": "Laundry Equipment",
            "suggested_urgency": "normal",
            "estimated_hours_min": 1.0,
            "estimated_hours_max": 2.0,
            "needs_onsite_inspection": True,
            "safety_flags": [],
            "customer_safety_advice": None,
            "customer_questions": ["Is the drain filter clear of coins or debris?"],
            "confidence": 0.88,
            "reasoning_brief": "Error code OE and drainage failure strongly correlate with drain pump blockage or mechanical failure."
        }
