# Hugin read-only display

ASUS Q-Fan regulates cooling independently of the shell. The owner connects
the radiator to CPU_FAN, the chassis hub to CHA_FAN1 and the full-speed
pump to AIO_PUMP. The Linux NCT6798 indices do not certify ASUS header
names. Group 1 and Group 2 show fan1 and fan2. Each tach reports one
speed. Unused 3–6 stay hidden. AIO Pump shows fan7 RPM.

For a unique NCT6798 in PWM mode, the group percentage is the rounded
hwmon pwmN byte times 100 divided by 255. The automatic reading is output
duty. A manual reading can be a setpoint. Neither measures airflow.
Ignore the differently scaled lm_sensors PWM values. Omit the percentage
when the byte is unavailable or invalid. NVIDIA supplies its own fan
percentage. Zero GPU demand displays Idle.

The bar turns urgent and the panel reports FAN STOPPED for a reported zero, RPM unavailable
for missing tach data and PUMP LOW for a positive pump reading below
2400 RPM. This visual threshold is deliberately below the observed
roughly 3100 RPM. It does not measure flow. Check the readings if the
warning persists. End load immediately if cooling is in doubt and shut
down safely if cooling is compromised.

Failed or overdue board samples lose their values. The existing timer
checks age every three seconds, expiring readings from probes started
at least 5.5 seconds ago. A frozen shell, a stuck hardware reading or
an unobserved display can prevent useful warnings. Check fresh readings
after login and resume. No alarms run independently of the shell.

Never write RTX 4090 fan controls. Never write motherboard or PSU controls.
