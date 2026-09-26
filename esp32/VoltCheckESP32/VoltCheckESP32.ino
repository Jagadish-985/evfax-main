#include <WiFi.h>
#include <WebServer.h>
#include "driver/twai.h"
#include "esp_timer.h"
#include "WebAssets.h"
// ESP32-WROOM, classic CAN, fixed 500 kbit/s. NO transmit call exists.
// TX23 is controller TX to transceiver CTX. RX22 receives transceiver CRX.
// TWAI listen-only disables acknowledgements/error-frame transmissions.
WebServer server(80);
constexpr uint32_t CAP=512;
struct Frame { uint64_t t; uint32_t seq,id; uint8_t ext,rtr,dlc,data[8]; };
Frame ringbuf[CAP];uint32_t nextSeq=0,bootId;bool canOK=false;
portMUX_TYPE mux=portMUX_INITIALIZER_UNLOCKED;
void receiveTask(void*) {
 twai_message_t m;
 for(;;)if(twai_receive(&m,pdMS_TO_TICKS(20))==ESP_OK){
  Frame f={};f.t=esp_timer_get_time();f.id=m.identifier;f.ext=m.extd;f.rtr=m.rtr;f.dlc=m.data_length_code;
  if(!m.rtr)memcpy(f.data,m.data,min((int)m.data_length_code,8));
