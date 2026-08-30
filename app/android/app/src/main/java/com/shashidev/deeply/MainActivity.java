package com.shashidev.deeply;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    registerPlugin(SessionPlugin.class);
    super.onCreate(savedInstanceState);
  }
}
