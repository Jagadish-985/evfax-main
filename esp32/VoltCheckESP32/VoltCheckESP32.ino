#include <WiFi.h>
#include <WebServer.h>
#include "driver/twai.h"
#include "esp_timer.h"
#include "WebAssets.h"
// ESP32-WROOM, classic CAN, fixed 500 kbit/s. NO transmit call exists.
// TX23 is controller TX to transceiver CTX. RX22 receives transceiver CRX.
// TWAI listen-only disables acknowledgements/error-frame transmissions.
WebServer server(80);
constexpr uint32_t CAP=2048;
struct Frame { uint64_t t; uint32_t seq,id; uint8_t ext,rtr,dlc,data[8]; };
Frame ringbuf[CAP];uint32_t nextSeq=0,bootId;bool canOK=false;
portMUX_TYPE mux=portMUX_INITIALIZER_UNLOCKED;
void receiveTask(void*) {
 twai_message_t m;
 for(;;)if(twai_receive(&m,pdMS_TO_TICKS(20))==ESP_OK){
  Frame f={};f.t=esp_timer_get_time();f.id=m.identifier;f.ext=m.extd;f.rtr=m.rtr;f.dlc=m.data_length_code;
  if(!m.rtr)memcpy(f.data,m.data,min((int)m.data_length_code,8));
  portENTER_CRITICAL(&mux);f.seq=nextSeq;ringbuf[nextSeq%CAP]=f;nextSeq++;portEXIT_CRITICAL(&mux);
 }
}
void framesHandler(){
 uint32_t since=strtoul(server.arg("since").c_str(),nullptr,10),head;
 portENTER_CRITICAL(&mux);head=nextSeq;portEXIT_CRITICAL(&mux);
 uint32_t oldest=head>CAP?head-CAP:0;if(since>head)since=head;
 uint32_t lost=since<oldest?oldest-since:0;if(since<oldest)since=oldest;
 static Frame batch[128];uint32_t n=min(head-since,(uint32_t)128),copied=0;
 portENTER_CRITICAL(&mux);
 for(uint32_t i=0;i<n;i++){Frame f=ringbuf[(since+i)%CAP];if(f.seq!=since+i)break;batch[copied++]=f;}
 portEXIT_CRITICAL(&mux);
 twai_status_info_t s={};if(canOK)twai_get_status_info(&s);
 String out;out.reserve(18000);
 out="{\"boot\":"+String(bootId)+",\"can_ok\":"+String(canOK?"true":"false")+",\"now_us\":"+String((unsigned long long)esp_timer_get_time());
 out+=",\"next\":"+String(head)+",\"cursor\":"+String(since+copied)+",\"lost\":"+String(lost);
 out+=",\"missed\":"+String(s.rx_missed_count)+",\"overrun\":"+String(s.rx_overrun_count)+",\"bus_errors\":"+String(s.bus_error_count)+",\"free_heap\":"+String(ESP.getFreeHeap())+",\"frames\":[";
 for(uint32_t i=0;i<copied;i++){Frame &f=batch[i];if(i)out+=",";out+="["+String(f.seq)+","+String((unsigned long long)f.t)+","+String(f.id)+","+String(f.ext)+","+String(f.rtr)+","+String(f.dlc);if(!f.rtr)for(int j=0;j<min((int)f.dlc,8);j++)out+=","+String(f.data[j]);out+="]";}
 out+="]}";server.sendHeader("Cache-Control","no-store");server.send(200,"application/json",out);
}
void assetsHandler(){
 String uri=server.uri();if(uri=="/")uri="/index.html";
 for(const auto &a:WEB_ASSETS)if(uri==a.path){
  server.sendHeader("Content-Encoding","gzip");server.sendHeader("Cache-Control","no-cache");
  server.sendHeader("X-Content-Type-Options","nosniff");
  server.send_P(200,a.mime,(const char*)a.data,a.size);return;
 }
 server.send(404,"text/plain","Not found");
}
void setup(){
 Serial.begin(115200);bootId=esp_random();
 twai_general_config_t g=TWAI_GENERAL_CONFIG_DEFAULT(GPIO_NUM_23,GPIO_NUM_22,TWAI_MODE_LISTEN_ONLY);
 g.tx_queue_len=0;g.rx_queue_len=256;
 twai_timing_config_t t=TWAI_TIMING_CONFIG_500KBITS();twai_filter_config_t f=TWAI_FILTER_CONFIG_ACCEPT_ALL();
 canOK=twai_driver_install(&g,&t,&f)==ESP_OK;
 if(canOK)canOK=twai_start()==ESP_OK;
 if(canOK)canOK=xTaskCreatePinnedToCore(receiveTask,"can-rx",4096,nullptr,3,nullptr,1)==pdPASS;
 WiFi.mode(WIFI_AP);WiFi.setSleep(false);WiFi.softAP("VoltCheck-CAN","VoltCheck29",1,0,1);
 server.on("/frames",HTTP_GET,framesHandler);server.onNotFound(assetsHandler);server.begin();
 Serial.printf("VoltCheck standalone: http://192.168.4.1/ | CAN receiver: %s | heap: %u\n",canOK?"ready":"FAILED",ESP.getFreeHeap());
}
void loop(){server.handleClient();delay(1);}
